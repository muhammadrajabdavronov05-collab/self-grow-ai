import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function requireAdmin(ctx: { supabase: any; userId: string }) {
  const { data, error } = await ctx.supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", ctx.userId)
    .eq("role", "admin")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden: admin only");
}

async function isAdmin(ctx: { supabase: any; userId: string }): Promise<boolean> {
  const { data } = await ctx.supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", ctx.userId)
    .eq("role", "admin")
    .maybeSingle();
  return !!data;
}

// Allows admins OR the user the questionnaire is assigned to. Returns the questionnaire row.
async function requireQuestionnaireManager(
  ctx: { supabase: any; userId: string },
  questionnaireId: string,
) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: q, error } = await supabaseAdmin
    .from("questionnaires")
    .select("id, created_by, assigned_to, status, payment_status, creation_method")
    .eq("id", questionnaireId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!q) throw new Error("Questionnaire not found.");
  const admin = await isAdmin(ctx);
  if (!admin && q.assigned_to !== ctx.userId) {
    throw new Error("You don't have access to this questionnaire.");
  }
  return { q, admin, supabaseAdmin };
}

export const getMyRole = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (error) throw new Error(error.message);
    const roles = (data ?? []).map((row: { role: string }) => row.role);
    return { role: roles.includes("admin") ? "admin" : "user" };
  });

function randomToken(len = 14) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const buf = new Uint8Array(len);
  crypto.getRandomValues(buf);
  let out = "";
  for (let i = 0; i < len; i++) out += alphabet[buf[i] % alphabet.length];
  return out;
}

// Admin accounts can only be granted directly in the database by the system owner.
// There is intentionally no self-service admin promotion endpoint.

export const listAllUsers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [{ data: profiles, error }, { data: roles }, { data: questionnaires }] =
      await Promise.all([
        supabaseAdmin
          .from("profiles")
          .select("id, email, full_name, created_at")
          .order("created_at", { ascending: false }),
        supabaseAdmin.from("user_roles").select("user_id, role"),
        supabaseAdmin.from("questionnaires").select("id, created_by, assigned_to"),
      ]);
    if (error) throw new Error(error.message);

    // Auth metadata (last sign-in) is only reachable through the Auth Admin API.
    const authMeta = new Map<string, { last_sign_in_at: string | null }>();
    let page = 1;
    for (;;) {
      const { data: list, error: authErr } = await supabaseAdmin.auth.admin.listUsers({
        page,
        perPage: 1000,
      });
      if (authErr) break;
      for (const u of list?.users ?? []) {
        authMeta.set(u.id, { last_sign_in_at: (u as any).last_sign_in_at ?? null });
      }
      if (!list || (list.users?.length ?? 0) < 1000) break;
      page += 1;
    }

    const qIds = (questionnaires ?? [])
      .filter((q: any) => q.created_by || q.assigned_to)
      .map((q: any) => q.id);
    const reportCounts = new Map<string, number>();
    if (qIds.length) {
      const { data: reports } = await supabaseAdmin
        .from("aggregate_reports")
        .select("questionnaire_id, creator_id");
      for (const r of reports ?? []) {
        const owner = (questionnaires ?? []).find((q: any) => q.id === r.questionnaire_id);
        const uid = owner?.assigned_to ?? owner?.created_by ?? r.creator_id;
        if (uid) reportCounts.set(uid, (reportCounts.get(uid) ?? 0) + 1);
      }
    }

    const adminIds = new Set(
      (roles ?? []).filter((r: any) => r.role === "admin").map((r: any) => r.user_id),
    );
    const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;

    const users = (profiles ?? []).map((p: any) => {
      const lastLogin = authMeta.get(p.id)?.last_sign_in_at ?? null;
      const questionnaireCount = (questionnaires ?? []).filter(
        (q: any) => q.assigned_to === p.id || q.created_by === p.id,
      ).length;
      const active = !!lastLogin && Date.now() - new Date(lastLogin).getTime() < THIRTY_DAYS;
      return {
        id: p.id,
        email: p.email,
        full_name: p.full_name,
        created_at: p.created_at,
        last_sign_in_at: lastLogin,
        is_admin: adminIds.has(p.id),
        status: active ? "active" : "inactive",
        questionnaire_count: questionnaireCount,
        report_count: reportCounts.get(p.id) ?? 0,
      };
    });
    return { users };
  });

// Admin-only: permanently delete a non-admin user and all their data.
export const deleteUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { userId: string }) => d)
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    if (!data.userId) throw new Error("Missing user.");
    if (data.userId === context.userId) throw new Error("You cannot delete your own account.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: adminRow } = await supabaseAdmin
      .from("user_roles")
      .select("role")
      .eq("user_id", data.userId)
      .eq("role", "admin")
      .maybeSingle();
    if (adminRow) throw new Error("Administrator accounts cannot be deleted.");

    // Questionnaires cascade to responses, answers and aggregate reports.
    const { error: qErr } = await supabaseAdmin
      .from("questionnaires")
      .delete()
      .or(`created_by.eq.${data.userId},assigned_to.eq.${data.userId}`);
    if (qErr) throw new Error(qErr.message);

    // Authored admin content stays, but loses its owner reference.
    await supabaseAdmin
      .from("question_templates")
      .update({ created_by: null })
      .eq("created_by", data.userId);
    await supabaseAdmin
      .from("public_questionnaire_templates")
      .update({ created_by: null })
      .eq("created_by", data.userId);

    // profiles + user_roles cascade from auth.users.
    const { error: delErr } = await supabaseAdmin.auth.admin.deleteUser(data.userId);
    if (delErr) throw new Error(delErr.message);
    return { ok: true };
  });

// Admin-only: search registered users by email or full name for questionnaire assignment.
export const searchUsers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { query: string }) => d)
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const q = (data.query ?? "").trim();
    let query = supabaseAdmin
      .from("profiles")
      .select("id, email, full_name")
      .order("created_at", { ascending: false })
      .limit(20);
    if (q) {
      const like = `%${q.replace(/[%_]/g, (m) => "\\" + m)}%`;
      query = query.or(`email.ilike.${like},full_name.ilike.${like}`);
    }
    const { data: rows, error } = await query;
    if (error) throw new Error(error.message);
    return { users: rows ?? [] };
  });

// -------- Question & Questionnaire CRUD --------

export const listQuestions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [{ data: questions }, { data: categories }] = await Promise.all([
      supabaseAdmin.from("questions").select("*, question_categories(name)").order("sort_order"),
      supabaseAdmin.from("question_categories").select("*").order("sort_order"),
    ]);
    return { questions: questions ?? [], categories: categories ?? [] };
  });

export const upsertQuestion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    id?: string;
    prompt: string;
    type: string;
    category_id?: string | null;
    options?: any;
    sort_order?: number;
    enabled?: boolean;
  }) => d)
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const payload: any = {
      prompt: data.prompt,
      type: data.type,
      category_id: data.category_id ?? null,
      options: data.options ?? {},
      sort_order: data.sort_order ?? 0,
      enabled: data.enabled ?? true,
    };
    if (data.id) payload.id = data.id;
    const { data: row, error } = await supabaseAdmin
      .from("questions")
      .upsert(payload)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return { question: row };
  });

export const deleteQuestion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => d)
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("questions").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const upsertCategory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id?: string; name: string; description?: string; sort_order?: number }) => d)
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const payload: any = {
      name: data.name,
      description: data.description ?? null,
      sort_order: data.sort_order ?? 0,
    };
    if (data.id) payload.id = data.id;
    const { data: row, error } = await supabaseAdmin.from("question_categories").upsert(payload).select().single();
    if (error) throw new Error(error.message);
    return { category: row };
  });

export const listQuestionnaires = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("questionnaires")
      .select("*, questionnaire_questions(count), responses(count)")
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    // Fetch completed counts separately
    const ids = (data ?? []).map((q: any) => q.id);
    let completedMap = new Map<string, number>();
    if (ids.length) {
      const { data: comps } = await supabaseAdmin
        .from("responses")
        .select("questionnaire_id")
        .in("questionnaire_id", ids)
        .eq("status", "completed");
      (comps ?? []).forEach((r: any) => {
        completedMap.set(r.questionnaire_id, (completedMap.get(r.questionnaire_id) ?? 0) + 1);
      });
    }
    const assigneeIds = Array.from(
      new Set((data ?? []).map((q: any) => q.assigned_to).filter(Boolean)),
    );
    const assigneeMap = new Map<string, { id: string; email: string | null; full_name: string | null }>();
    if (assigneeIds.length) {
      const { data: profs } = await supabaseAdmin
        .from("profiles")
        .select("id, email, full_name")
        .in("id", assigneeIds);
      (profs ?? []).forEach((p: any) => assigneeMap.set(p.id, p));
    }
    const { data: pubTpls } = await supabaseAdmin
      .from("public_questionnaire_templates")
      .select("id, title");
    const pubTplMap = new Map((pubTpls ?? []).map((t: any) => [t.id, t.title]));
    const enriched = (data ?? []).map((q: any) => ({
      ...q,
      total_responses: q.responses?.[0]?.count ?? 0,
      completed_responses: completedMap.get(q.id) ?? 0,
      question_count: q.questionnaire_questions?.[0]?.count ?? 0,
      assignee: q.assigned_to ? assigneeMap.get(q.assigned_to) ?? null : null,
      public_template_title: q.public_template_id ? pubTplMap.get(q.public_template_id) ?? null : null,
    }));
    return { questionnaires: enriched };
  });

// Available to any authenticated user; returns questionnaires assigned to them.
export const listMyQuestionnaires = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("questionnaires")
      .select("*, questionnaire_questions(count), responses(count)")
      .eq("assigned_to", context.userId)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    const ids = (data ?? []).map((q: any) => q.id);
    const completedMap = new Map<string, number>();
    if (ids.length) {
      const { data: comps } = await supabaseAdmin
        .from("responses")
        .select("questionnaire_id")
        .in("questionnaire_id", ids)
        .eq("status", "completed");
      (comps ?? []).forEach((r: any) => {
        completedMap.set(r.questionnaire_id, (completedMap.get(r.questionnaire_id) ?? 0) + 1);
      });
    }
    const enriched = (data ?? []).map((q: any) => ({
      ...q,
      total_responses: q.responses?.[0]?.count ?? 0,
      completed_responses: completedMap.get(q.id) ?? 0,
      question_count: q.questionnaire_questions?.[0]?.count ?? 0,
    }));
    return { questionnaires: enriched };
  });

export const createQuestionnaire = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    title: string;
    description?: string;
    questionIds: string[];
    assignedTo: string;
    expiresAt?: string | null;
  }) => d)
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (!data.assignedTo) throw new Error("Please assign the questionnaire to a registered user.");
    // Ensure the target is a real registered user (has a profile row).
    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("id")
      .eq("id", data.assignedTo)
      .maybeSingle();
    if (!profile) throw new Error("Selected user was not found.");
    const share_token = randomToken(14);
    const { data: q, error } = await supabaseAdmin
      .from("questionnaires")
      .insert({
        title: data.title,
        description: data.description ?? null,
        created_by: context.userId,
        assigned_to: data.assignedTo,
        expires_at: data.expiresAt ?? null,
        share_token,
      })
      .select()
      .single();
    if (error) throw new Error(error.message);
    if (data.questionIds.length) {
      const rows = data.questionIds.map((qid, i) => ({
        questionnaire_id: q.id,
        question_id: qid,
        sort_order: i,
      }));
      const { error: linkErr } = await supabaseAdmin.from("questionnaire_questions").insert(rows);
      if (linkErr) throw new Error(linkErr.message);
    }
    return { questionnaire: q };
  });

export const setInvitationTarget = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { questionnaireId: string; target: number }) => d)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await requireQuestionnaireManager(context, data.questionnaireId);
    const { error } = await supabaseAdmin
      .from("questionnaires")
      .update({ invitation_target: Math.max(0, Math.floor(data.target)) })
      .eq("id", data.questionnaireId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const closeQuestionnaire = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { questionnaireId: string }) => d)
  .handler(async ({ data, context }) => {
    const { q, supabaseAdmin } = await requireQuestionnaireManager(context, data.questionnaireId);

    const minRequired = Math.max(0, (q as any).min_required_responses ?? 0);
    if (minRequired > 0) {
      const { count } = await supabaseAdmin
        .from("responses")
        .select("id", { count: "exact", head: true })
        .eq("questionnaire_id", data.questionnaireId)
        .eq("status", "completed");
      if ((count ?? 0) < minRequired) {
        throw new Error(
          `This questionnaire needs at least ${minRequired} completed responses before the AI report can be generated (currently ${count ?? 0}).`,
        );
      }
    }

    if (q.status !== "closed") {
      const { error: uErr } = await supabaseAdmin
        .from("questionnaires")
        .update({ status: "closed", closed_at: new Date().toISOString() })
        .eq("id", data.questionnaireId);
      if (uErr) throw new Error(uErr.message);
    }

    // Self-service questionnaires need AI feedback unlocked before analysis runs.
    if (q.payment_status === "unpaid") {
      return { ok: true, paymentRequired: true as const };
    }

    const { generateAggregateReport } = await import("./ai-report.server");
    try {
      await generateAggregateReport(data.questionnaireId);
    } catch (e) {
      console.error("Aggregate report failed:", e);
      throw new Error(
        "Questionnaire closed but AI report generation failed. You can retry from the report page. Details: " +
          (e instanceof Error ? e.message : String(e)),
      );
    }
    return { ok: true, paymentRequired: false as const };
  });

export const reopenQuestionnaire = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { questionnaireId: string }) => d)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await requireQuestionnaireManager(context, data.questionnaireId);
    const { error } = await supabaseAdmin
      .from("questionnaires")
      .update({ status: "open", closed_at: null })
      .eq("id", data.questionnaireId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteQuestionnaire = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { questionnaireId: string }) => d)
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("questionnaires")
      .delete()
      .eq("id", data.questionnaireId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const questionnaireStats = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { questionnaireId: string }) => d)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await requireQuestionnaireManager(context, data.questionnaireId);
    const { data: q } = await supabaseAdmin
      .from("questionnaires")
      .select("id, title, share_token, status, invitation_target, closed_at, created_by, assigned_to")
      .eq("id", data.questionnaireId)
      .maybeSingle();
    if (!q) throw new Error("Questionnaire not found.");
    const { data: rs } = await supabaseAdmin
      .from("responses")
      .select("status")
      .eq("questionnaire_id", data.questionnaireId);
    let total = 0, completed = 0;
    (rs ?? []).forEach((r: any) => {
      total++;
      if (r.status === "completed") completed++;
    });
    return {
      questionnaire: q,
      total_responses: total,
      completed_responses: completed,
      remaining: Math.max(0, (q.invitation_target ?? 0) - completed),
      percent: q.invitation_target
        ? Math.round((completed / q.invitation_target) * 100)
        : null,
    };
  });

export const adminStats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [qs, resps, reps] = await Promise.all([
      supabaseAdmin
        .from("questionnaires")
        .select("id, status", { count: "exact" })
        .eq("created_by", context.userId),
      supabaseAdmin
        .from("responses")
        .select("status")
        .eq("creator_id", context.userId),
      supabaseAdmin
        .from("aggregate_reports")
        .select("questionnaire_id", { count: "exact", head: true })
        .eq("creator_id", context.userId),
    ]);
    const questionnairesByStatus = { open: 0, closed: 0 };
    (qs.data ?? []).forEach((q: any) => {
      questionnairesByStatus[q.status as "open" | "closed"] += 1;
    });
    const respByStatus = { in_progress: 0, completed: 0 };
    (resps.data ?? []).forEach((r: any) => {
      respByStatus[r.status as "in_progress" | "completed"] += 1;
    });
    return {
      totalQuestionnaires: qs.count ?? 0,
      questionnairesByStatus,
      totalResponses: (resps.data ?? []).length,
      respByStatus,
      totalReports: reps.count ?? 0,
    };
  });
// -------- Categories --------

export const deleteCategory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; moveToCategoryId?: string | null }) => d)
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { count, error: cErr } = await supabaseAdmin
      .from("questions")
      .select("id", { count: "exact", head: true })
      .eq("category_id", data.id);
    if (cErr) throw new Error(cErr.message);
    const questionCount = count ?? 0;
    if (questionCount > 0) {
      if (data.moveToCategoryId === undefined) {
        throw new Error(
          `This category still contains ${questionCount} question(s). Choose where to move them first.`,
        );
      }
      const target = data.moveToCategoryId ?? null;
      if (target === data.id) throw new Error("Choose a different target category.");
      const { error: mErr } = await supabaseAdmin
        .from("questions")
        .update({ category_id: target })
        .eq("category_id", data.id);
      if (mErr) throw new Error(mErr.message);
    }
    const { error } = await supabaseAdmin.from("question_categories").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true, moved: questionCount };
  });

export const categoryUsage = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.from("questions").select("category_id");
    if (error) throw new Error(error.message);
    const counts: Record<string, number> = {};
    (data ?? []).forEach((q: any) => {
      if (q.category_id) counts[q.category_id] = (counts[q.category_id] ?? 0) + 1;
    });
    return { counts };
  });

// -------- Question packs --------

export const listPacks = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [{ data: packs }, { data: questions }, { data: categories }] = await Promise.all([
      supabaseAdmin.from("question_packs").select("*").order("sort_order").order("name"),
      supabaseAdmin
        .from("questions")
        .select("*, question_categories(name)")
        .order("sort_order"),
      supabaseAdmin.from("question_categories").select("*").order("sort_order"),
    ]);
    return {
      packs: packs ?? [],
      questions: questions ?? [],
      categories: categories ?? [],
    };
  });

export const upsertPack = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id?: string; name: string; description?: string | null; sort_order?: number }) => d)
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const name = (data.name ?? "").trim();
    if (!name) throw new Error("Pack name is required.");
    const payload: any = {
      name,
      description: data.description ?? null,
      sort_order: data.sort_order ?? 0,
    };
    if (data.id) payload.id = data.id;
    const { data: row, error } = await supabaseAdmin
      .from("question_packs")
      .upsert(payload)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return { pack: row };
  });

export const deletePack = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => d)
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // Questions are preserved; they simply return to the ungrouped list.
    const { error } = await supabaseAdmin.from("question_packs").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// Assign (or unassign with packId: null) questions to a single pack.
export const setQuestionsPack = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { packId: string | null; questionIds: string[] }) => d)
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (!data.questionIds?.length) return { ok: true, updated: 0 };
    const { error } = await supabaseAdmin
      .from("questions")
      .update({ pack_id: data.packId })
      .in("id", data.questionIds);
    if (error) throw new Error(error.message);
    return { ok: true, updated: data.questionIds.length };
  });

// -------- Question templates --------

export const listTemplates = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [{ data: templates }, { data: tplPacks }, { data: tplQuestions }, { data: packs }, { data: questions }] =
      await Promise.all([
        supabaseAdmin.from("question_templates").select("*").order("created_at", { ascending: false }),
        supabaseAdmin.from("question_template_packs").select("*").order("sort_order"),
        supabaseAdmin.from("question_template_questions").select("*").order("sort_order"),
        supabaseAdmin.from("question_packs").select("*").order("sort_order").order("name"),
        supabaseAdmin.from("questions").select("id, prompt, type, pack_id, category_id, enabled, sort_order").order("sort_order"),
      ]);
    const questionsById = new Map((questions ?? []).map((q: any) => [q.id, q]));
    const byPack = new Map<string, any[]>();
    (questions ?? []).forEach((q: any) => {
      if (!q.pack_id) return;
      const arr = byPack.get(q.pack_id) ?? [];
      arr.push(q);
      byPack.set(q.pack_id, arr);
    });
    const enriched = (templates ?? []).map((t: any) => {
      const packIds = (tplPacks ?? []).filter((r: any) => r.template_id === t.id).map((r: any) => r.pack_id);
      const manualIds = (tplQuestions ?? []).filter((r: any) => r.template_id === t.id).map((r: any) => r.question_id);
      const resolved = new Map<string, any>();
      packIds.forEach((pid: string) => (byPack.get(pid) ?? []).forEach((q: any) => resolved.set(q.id, q)));
      manualIds.forEach((qid: string) => {
        const q = questionsById.get(qid);
        if (q) resolved.set(qid, q);
      });
      return {
        ...t,
        pack_ids: packIds,
        manual_question_ids: manualIds,
        questions: Array.from(resolved.values()),
        question_count: resolved.size,
      };
    });
    return { templates: enriched, packs: packs ?? [], questions: questions ?? [] };
  });

export const upsertTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    id?: string;
    name: string;
    description?: string | null;
    packIds: string[];
    questionIds: string[];
    excludedQuestionIds?: string[];
  }) => d)
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const name = (data.name ?? "").trim();
    if (!name) throw new Error("Template name is required.");
    const payload: any = { name, description: data.description ?? null };
    if (data.id) payload.id = data.id;
    else payload.created_by = context.userId;
    const { data: tpl, error } = await supabaseAdmin
      .from("question_templates")
      .upsert(payload)
      .select()
      .single();
    if (error) throw new Error(error.message);

    await supabaseAdmin.from("question_template_packs").delete().eq("template_id", tpl.id);
    await supabaseAdmin.from("question_template_questions").delete().eq("template_id", tpl.id);

    if (data.packIds?.length) {
      const { error: pErr } = await supabaseAdmin.from("question_template_packs").insert(
        data.packIds.map((pid, i) => ({ template_id: tpl.id, pack_id: pid, sort_order: i })),
      );
      if (pErr) throw new Error(pErr.message);
    }
    if (data.questionIds?.length) {
      const { error: qErr } = await supabaseAdmin.from("question_template_questions").insert(
        data.questionIds.map((qid, i) => ({ template_id: tpl.id, question_id: qid, sort_order: i })),
      );
      if (qErr) throw new Error(qErr.message);
    }
    return { template: tpl };
  });

export const duplicateTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => d)
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: src, error } = await supabaseAdmin
      .from("question_templates")
      .select("*")
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!src) throw new Error("Template not found.");
    const { data: copy, error: cErr } = await supabaseAdmin
      .from("question_templates")
      .insert({ name: `${src.name} (copy)`, description: src.description, created_by: context.userId })
      .select()
      .single();
    if (cErr) throw new Error(cErr.message);
    const [{ data: packs }, { data: qs }] = await Promise.all([
      supabaseAdmin.from("question_template_packs").select("pack_id, sort_order").eq("template_id", data.id),
      supabaseAdmin.from("question_template_questions").select("question_id, sort_order").eq("template_id", data.id),
    ]);
    if (packs?.length) {
      await supabaseAdmin.from("question_template_packs").insert(
        packs.map((r: any) => ({ template_id: copy.id, pack_id: r.pack_id, sort_order: r.sort_order })),
      );
    }
    if (qs?.length) {
      await supabaseAdmin.from("question_template_questions").insert(
        qs.map((r: any) => ({ template_id: copy.id, question_id: r.question_id, sort_order: r.sort_order })),
      );
    }
    return { template: copy };
  });

export const deleteTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => d)
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("question_templates").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// -------- Public (self-service) questionnaire templates --------

// Resolves the ordered question ids covered by a set of question templates
// (their packs + individually attached questions).
async function resolveTemplateQuestionIds(supabaseAdmin: any, templateIds: string[]) {
  if (!templateIds.length) return [] as string[];
  const [{ data: tplPacks }, { data: tplQuestions }] = await Promise.all([
    supabaseAdmin
      .from("question_template_packs")
      .select("template_id, pack_id, sort_order")
      .in("template_id", templateIds)
      .order("sort_order"),
    supabaseAdmin
      .from("question_template_questions")
      .select("template_id, question_id, sort_order")
      .in("template_id", templateIds)
      .order("sort_order"),
  ]);
  const packIds = Array.from(new Set((tplPacks ?? []).map((r: any) => r.pack_id)));
  let packQuestions: any[] = [];
  if (packIds.length) {
    const { data } = await supabaseAdmin
      .from("questions")
      .select("id, pack_id, sort_order")
      .in("pack_id", packIds)
      .eq("enabled", true)
      .order("sort_order");
    packQuestions = data ?? [];
  }
  const ordered: string[] = [];
  const seen = new Set<string>();
  const push = (id: string) => {
    if (id && !seen.has(id)) { seen.add(id); ordered.push(id); }
  };
  packQuestions.forEach((q: any) => push(q.id));
  (tplQuestions ?? []).forEach((r: any) => push(r.question_id));
  return ordered;
}

async function enrichPublicTemplates(supabaseAdmin: any, rows: any[]) {
  const ids = rows.map((r: any) => r.id);
  if (!ids.length) return [];
  const { data: links } = await supabaseAdmin
    .from("public_template_question_templates")
    .select("public_template_id, template_id, sort_order")
    .in("public_template_id", ids)
    .order("sort_order");
  const { data: qTemplates } = await supabaseAdmin
    .from("question_templates")
    .select("id, name");
  const nameById = new Map((qTemplates ?? []).map((t: any) => [t.id, t.name]));
  const out: any[] = [];
  for (const row of rows) {
    const templateIds = (links ?? [])
      .filter((l: any) => l.public_template_id === row.id)
      .map((l: any) => l.template_id);
    const questionIds = await resolveTemplateQuestionIds(supabaseAdmin, templateIds);
    out.push({
      ...row,
      question_template_ids: templateIds,
      question_template_names: templateIds.map((id: string) => nameById.get(id)).filter(Boolean),
      question_count: questionIds.length,
    });
  }
  return out;
}

// Admin: every public template (enabled or not).
export const listPublicTemplates = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [{ data: rows, error }, { data: qTemplates }] = await Promise.all([
      supabaseAdmin
        .from("public_questionnaire_templates")
        .select("*")
        .order("sort_order")
        .order("created_at", { ascending: false }),
      supabaseAdmin.from("question_templates").select("id, name, description").order("name"),
    ]);
    if (error) throw new Error(error.message);
    return {
      publicTemplates: await enrichPublicTemplates(supabaseAdmin, rows ?? []),
      questionTemplates: qTemplates ?? [],
    };
  });

export const upsertPublicTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    id?: string;
    title: string;
    description?: string | null;
    recommendedRespondents?: number;
    minRequiredResponses?: number;
    enabled?: boolean;
    questionTemplateIds: string[];
  }) => d)
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const title = (data.title ?? "").trim();
    if (!title) throw new Error("Title is required.");
    if (!data.questionTemplateIds?.length) {
      throw new Error("Select at least one question template.");
    }
    const payload: any = {
      title,
      description: data.description ?? null,
      recommended_respondents: Math.max(1, Math.floor(data.recommendedRespondents ?? 10)),
      min_required_responses: Math.max(0, Math.floor(data.minRequiredResponses ?? 10)),
      enabled: data.enabled ?? true,
    };
    if (data.id) payload.id = data.id;
    else payload.created_by = context.userId;
    const { data: row, error } = await supabaseAdmin
      .from("public_questionnaire_templates")
      .upsert(payload)
      .select()
      .single();
    if (error) throw new Error(error.message);

    await supabaseAdmin
      .from("public_template_question_templates")
      .delete()
      .eq("public_template_id", row.id);
    const { error: lErr } = await supabaseAdmin
      .from("public_template_question_templates")
      .insert(
        data.questionTemplateIds.map((tid, i) => ({
          public_template_id: row.id,
          template_id: tid,
          sort_order: i,
        })),
      );
    if (lErr) throw new Error(lErr.message);
    return { publicTemplate: row };
  });

export const setPublicTemplateEnabled = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; enabled: boolean }) => d)
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("public_questionnaire_templates")
      .update({ enabled: data.enabled })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deletePublicTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => d)
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("public_questionnaire_templates")
      .delete()
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// Any signed-in user: catalogue of enabled public templates.
export const listAvailablePublicTemplates = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows, error } = await supabaseAdmin
      .from("public_questionnaire_templates")
      .select("id, title, description, recommended_respondents, min_required_responses, created_at")
      .eq("enabled", true)
      .order("sort_order")
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return { publicTemplates: await enrichPublicTemplates(supabaseAdmin, rows ?? []) };
  });

// Any signed-in user: create their own questionnaire from an enabled public template.
export const startSelfServiceQuestionnaire = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { publicTemplateId: string }) => d)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: tpl, error } = await supabaseAdmin
      .from("public_questionnaire_templates")
      .select("*")
      .eq("id", data.publicTemplateId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!tpl || !tpl.enabled) throw new Error("This questionnaire template is not available.");

    const { data: links } = await supabaseAdmin
      .from("public_template_question_templates")
      .select("template_id, sort_order")
      .eq("public_template_id", tpl.id)
      .order("sort_order");
    const questionIds = await resolveTemplateQuestionIds(
      supabaseAdmin,
      (links ?? []).map((l: any) => l.template_id),
    );
    if (!questionIds.length) throw new Error("This template has no questions yet.");

    const share_token = randomToken(14);
    const { data: q, error: cErr } = await supabaseAdmin
      .from("questionnaires")
      .insert({
        title: tpl.title,
        description: tpl.description,
        created_by: context.userId,
        assigned_to: context.userId,
        share_token,
        creation_method: "self_service",
        public_template_id: tpl.id,
        payment_status: "unpaid",
        invitation_target: tpl.recommended_respondents ?? 0,
        min_required_responses: Math.max(0, tpl.min_required_responses ?? 0),
      })
      .select()
      .single();
    if (cErr) throw new Error(cErr.message);

    const { error: linkErr } = await supabaseAdmin.from("questionnaire_questions").insert(
      questionIds.map((qid, i) => ({ questionnaire_id: q.id, question_id: qid, sort_order: i })),
    );
    if (linkErr) throw new Error(linkErr.message);

    return { questionnaire: q, questionCount: questionIds.length };
  });

// Unlocks AI feedback for a questionnaire and generates the report.
// Admin-only override: normal users go through Stripe Checkout (see payments.functions.ts).
export const unlockAiFeedback = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { questionnaireId: string }) => d)
  .handler(async ({ data, context }) => {
    const { q, admin, supabaseAdmin } = await requireQuestionnaireManager(context, data.questionnaireId);
    // Payment bypass guard: when paid reports are active only admins may unlock without paying.
    if (!admin) {
      const { resolveCharge } = await import("./stripe.server");
      const charge = await resolveCharge(supabaseAdmin, context.userId, q);
      if (charge.required) {
        throw new Error("Payment is required to unlock this AI report. Please complete checkout.");
      }
    }
    const minRequired = Math.max(0, (q as any).min_required_responses ?? 0);
    if (minRequired > 0) {
      const { count } = await supabaseAdmin
        .from("responses")
        .select("id", { count: "exact", head: true })
        .eq("questionnaire_id", data.questionnaireId)
        .eq("status", "completed");
      if ((count ?? 0) < minRequired) {
        throw new Error(
          `AI feedback unlocks after at least ${minRequired} completed responses (currently ${count ?? 0}).`,
        );
      }
    }
    const { error } = await supabaseAdmin
      .from("questionnaires")
      .update({ payment_status: "paid" })
      .eq("id", data.questionnaireId);
    if (error) throw new Error(error.message);

    if (q.status === "closed") {
      const { data: existing } = await supabaseAdmin
        .from("aggregate_reports")
        .select("questionnaire_id")
        .eq("questionnaire_id", data.questionnaireId)
        .maybeSingle();
      if (!existing) {
        const { generateAggregateReport } = await import("./ai-report.server");
        await generateAggregateReport(data.questionnaireId);
      }
    }
    return { ok: true };
  });
