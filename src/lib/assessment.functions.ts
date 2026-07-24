import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// Admin-triggered regeneration of an aggregate AI report for a questionnaire.
export const regenerateAggregateReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { questionnaireId: string }) => data)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Admin OR the user this questionnaire is assigned to may regenerate.
    const { data: q } = await supabaseAdmin
      .from("questionnaires")
      .select("id, created_by, assigned_to")
      .eq("id", data.questionnaireId)
      .maybeSingle();
    if (!q) throw new Error("Questionnaire not found.");
    const { data: adminRow } = await context.supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId)
      .eq("role", "admin")
      .maybeSingle();
    const admin = !!adminRow;
    if (!admin && q.assigned_to !== context.userId) {
      throw new Error("You don't have access to this questionnaire.");
    }

    await supabaseAdmin
      .from("aggregate_reports")
      .delete()
      .eq("questionnaire_id", data.questionnaireId);

    const { generateAggregateReport } = await import("./ai-report.server");
    await generateAggregateReport(data.questionnaireId);
    return { ok: true };
  });
