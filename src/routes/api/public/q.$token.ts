import { createFileRoute } from "@tanstack/react-router";

async function loadQuestionnaireByToken(token: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: q, error } = await supabaseAdmin
    .from("questionnaires")
    .select("id, title, description, status, closed_at, created_by, share_token")
    .eq("share_token", token)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!q) return { status: 404 as const };
  const { data: qq } = await supabaseAdmin
    .from("questionnaire_questions")
    .select("sort_order, questions(id, prompt, type, options)")
    .eq("questionnaire_id", q.id)
    .order("sort_order");
  const questions = (qq ?? []).map((r: any) => r.questions).filter(Boolean);
  return {
    status: 200 as const,
    body: {
      questionnaire: {
        id: q.id,
        title: q.title,
        description: q.description,
        status: q.status,
        creator_id: q.created_by,
      },
      questions,
    },
  };
}

export const Route = createFileRoute("/api/public/q/$token")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const res = await loadQuestionnaireByToken(params.token);
        if (res.status === 404) return new Response("Not found", { status: 404 });
        return Response.json(res.body);
      },
    },
  },
});
