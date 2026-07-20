import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const Body = z.object({
  responseId: z.string().uuid(),
  sessionToken: z.string().min(16).max(128),
  questionId: z.string().uuid(),
  value: z.any(),
});

export const Route = createFileRoute("/api/public/response/answer")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let payload: unknown;
        try { payload = await request.json(); } catch { return new Response("Bad JSON", { status: 400 }); }
        const parsed = Body.safeParse(payload);
        if (!parsed.success) return new Response("Invalid input", { status: 400 });
        const { responseId, sessionToken, questionId, value } = parsed.data;

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: resp } = await supabaseAdmin
          .from("responses")
          .select("id, status, questionnaire_id, questionnaires!inner(status)")
          .eq("id", responseId)
          .eq("session_token", sessionToken)
          .maybeSingle();
        if (!resp) return new Response("Not found", { status: 404 });
        if (resp.status === "completed") {
          return Response.json({ error: "Already submitted." }, { status: 403 });
        }
        if ((resp as any).questionnaires?.status !== "open") {
          return Response.json({ error: "Questionnaire is closed." }, { status: 403 });
        }

        // Verify question belongs to this questionnaire.
        const { data: link } = await supabaseAdmin
          .from("questionnaire_questions")
          .select("questionnaire_id")
          .eq("questionnaire_id", resp.questionnaire_id)
          .eq("question_id", questionId)
          .maybeSingle();
        if (!link) return new Response("Question not in questionnaire", { status: 400 });

        const { error } = await supabaseAdmin
          .from("response_answers")
          .upsert(
            { response_id: responseId, question_id: questionId, value, updated_at: new Date().toISOString() },
            { onConflict: "response_id,question_id" },
          );
        if (error) return new Response(error.message, { status: 500 });
        return Response.json({ ok: true });
      },
    },
  },
});
