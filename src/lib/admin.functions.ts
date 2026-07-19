import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function requireAdmin(ctx: { supabase: any; userId: string }) {
  const { data, error } = await ctx.supabase.rpc("has_role", {
    _user_id: ctx.userId,
    _role: "admin",
  });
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
    const expected = process.env.ADMIN_INVITE_CODE;
    if (!expected) throw new Error("Admin invite code is not configured on the server.");
    if (data.code !== expected) throw new Error("Invalid admin invite code.");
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
      .select("id, token, status, created_at, completed_at, expires_at, questionnaire_id, assigned_user_id, questionnaires(title), profiles!assignments_assigned_user_id_fkey(email,full_name)")
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return { assignments: data };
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