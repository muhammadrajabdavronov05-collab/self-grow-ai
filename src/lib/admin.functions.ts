import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function requireAdmin(ctx: { supabase: any; userId: string }) {
  // Query user_roles directly under RLS ("roles self read" allows self-lookup).
  const { data, error } = await ctx.supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", ctx.userId)
    .eq("role", "admin")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden: admin only");
}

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
    return { ok: true };
  });

export const createAssignment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { questionnaireId: string; userEmail: string; expiresInDays?: number }) => data)
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // Find user by email
    const { data: userList, error: uErr } = await supabaseAdmin
      .from("profiles")
      .select("id, email")
      .eq("email", data.userEmail.toLowerCase().trim())
      .maybeSingle();
    if (uErr) throw new Error(uErr.message);
    if (!userList) throw new Error("No user with that email has signed up yet.");

    const token = randomToken(14);
    const expires_at = data.expiresInDays
      ? new Date(Date.now() + data.expiresInDays * 86400000).toISOString()
      : null;

    const { data: assign, error } = await supabaseAdmin
      .from("assignments")
      .insert({
        questionnaire_id: data.questionnaireId,
        assigned_user_id: userList.id,
        token,
        expires_at,
      })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return { assignment: assign };
  });

export const resetAssignment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { assignmentId: string }) => data)
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("assignments")
      .update({ status: "waiting", started_at: null, completed_at: null })
      .eq("id", data.assignmentId);
    if (error) throw new Error(error.message);
    // Optionally delete report so it will regenerate
    await supabaseAdmin.from("reports").delete().eq("assignment_id", data.assignmentId);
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

export const listAllAssignments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("assignments")
      .select("id, token, status, created_at, completed_at, expires_at, questionnaire_id, assigned_user_id, questionnaires(title)")
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    // Attach profiles manually (assigned_user_id refs auth.users, not profiles)
    const userIds = Array.from(new Set((data ?? []).map((a: any) => a.assigned_user_id)));
    const { data: profiles } = await supabaseAdmin
      .from("profiles")
      .select("id, email, full_name")
      .in("id", userIds.length ? userIds : ["00000000-0000-0000-0000-000000000000"]);
    const pmap = new Map((profiles ?? []).map((p: any) => [p.id, p]));
    const enriched = (data ?? []).map((a: any) => ({ ...a, profile: pmap.get(a.assigned_user_id) ?? null }));
    return { assignments: enriched };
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
      .select("*, questionnaire_questions(count)")
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return { questionnaires: data ?? [] };
  });

export const createQuestionnaire = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { title: string; description?: string; questionIds: string[] }) => d)
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: q, error } = await supabaseAdmin
      .from("questionnaires")
      .insert({ title: data.title, description: data.description ?? null, created_by: context.userId })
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

export const deleteAssignment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => d)
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.from("assignments").delete().eq("id", data.id);
    return { ok: true };
  });

export const adminStats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [users, assigns, reports] = await Promise.all([
      supabaseAdmin.from("profiles").select("id", { count: "exact", head: true }),
      supabaseAdmin.from("assignments").select("status"),
      supabaseAdmin.from("reports").select("id", { count: "exact", head: true }),
    ]);
    const byStatus: Record<string, number> = { waiting: 0, in_progress: 0, completed: 0, expired: 0 };
    (assigns.data ?? []).forEach((a: any) => { byStatus[a.status] = (byStatus[a.status] ?? 0) + 1; });
    return {
      totalUsers: users.count ?? 0,
      totalReports: reports.count ?? 0,
      byStatus,
      totalAssignments: assigns.data?.length ?? 0,
    };
  });