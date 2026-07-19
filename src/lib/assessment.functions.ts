import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const acceptInvite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { token: string }) => data)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: assign, error } = await supabaseAdmin
      .from("assignments")
      .select("*")
      .eq("token", data.token)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!assign) throw new Error("Invitation not found.");
    if (assign.assigned_user_id !== context.userId) {
      throw new Error("This invitation was issued to a different account.");
    }
    if (assign.status === "expired") throw new Error("This invitation has expired.");
    return { assignmentId: assign.id, status: assign.status };
  });

export const finishAssessment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { assignmentId: string }) => data)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // Verify ownership
    const { data: assign, error: aErr } = await supabaseAdmin
      .from("assignments")
      .select("*")
      .eq("id", data.assignmentId)
      .maybeSingle();
    if (aErr) throw new Error(aErr.message);
    if (!assign) throw new Error("Assignment not found.");
    if (assign.assigned_user_id !== context.userId) throw new Error("Not your assignment.");
    if (assign.status === "completed") return { ok: true, already: true };

    // Lock it
    const { error: uErr } = await supabaseAdmin
      .from("assignments")
      .update({ status: "completed", completed_at: new Date().toISOString() })
      .eq("id", data.assignmentId);
    if (uErr) throw new Error(uErr.message);

    // Kick off report generation now (blocking so we know the outcome)
    const { generateReportInternal } = await import("./ai-report.server");
    try {
      await generateReportInternal(data.assignmentId);
    } catch (e) {
      console.error("Report generation failed:", e);
      throw new Error(
        "The assessment was saved but generating the AI report failed. An admin can retry it. Details: " +
          (e instanceof Error ? e.message : String(e)),
      );
    }
    return { ok: true };
  });

export const regenerateReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { assignmentId: string }) => data)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // Admin only — check via RLS-scoped self-read of user_roles.
    const { data: isAdmin } = await context.supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId)
      .eq("role", "admin")
      .maybeSingle();
    if (!isAdmin) throw new Error("Admin only.");
    await supabaseAdmin.from("reports").delete().eq("assignment_id", data.assignmentId);
    const { generateReportInternal } = await import("./ai-report.server");
    await generateReportInternal(data.assignmentId);
    return { ok: true };
  });