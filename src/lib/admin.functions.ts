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
    .select("id, created_by, assigned_to, status")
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

export const promoteToAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { code: string }) => data)
  .handler(async ({ data, context }) => {
    const expected = "Hello";
    if (typeof data.code !== "string" || data.code !== expected) {
      throw new Error("Invalid administrator code.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("user_roles")
      .upsert({ user_id: context.userId, role: "admin" }, { onConflict: "user_id,role" });
    if (error) throw new Error(error.message);
    const { error: cleanupError } = await supabaseAdmin
      .from("user_roles")
      .delete()
      .eq("user_id", context.userId)
      .eq("role", "user");
    if (cleanupError) throw new Error(cleanupError.message);
    return { ok: true };
  });

export const listAllUsers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("profiles")
      .select("id, email, full_name, created_at")
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return { users: data };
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
    const enriched = (data ?? []).map((q: any) => ({
      ...q,
      total_responses: q.responses?.[0]?.count ?? 0,
      completed_responses: completedMap.get(q.id) ?? 0,
      question_count: q.questionnaire_questions?.[0]?.count ?? 0,
      assignee: q.assigned_to ? assigneeMap.get(q.assigned_to) ?? null : null,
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

    if (q.status !== "closed") {
      const { error: uErr } = await supabaseAdmin
        .from("questionnaires")
        .update({ status: "closed", closed_at: new Date().toISOString() })
        .eq("id", data.questionnaireId);
      if (uErr) throw new Error(uErr.message);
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
    return { ok: true };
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