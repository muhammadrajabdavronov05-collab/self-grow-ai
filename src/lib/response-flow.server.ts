// Shared server-only implementation of the anonymous response flow.
// Used by the public API routes AND the internal simulator, so both take the
// exact same code path (start -> answer -> submit).

export class FlowError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function randomToken(len = 32) {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function startResponse(token: string): Promise<{ responseId: string; sessionToken: string }> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: q, error: qErr } = await supabaseAdmin
    .from("questionnaires")
    .select("id, status, created_by")
    .eq("share_token", token)
    .maybeSingle();
  if (qErr) throw new FlowError(`Questionnaire lookup failed: ${qErr.message}`, 500);
  if (!q || !q.created_by) throw new FlowError("Questionnaire not found for that share link.", 404);
  if (q.status !== "open") throw new FlowError("This questionnaire is closed.", 403);

  const sessionToken = randomToken(32);
  const { data: resp, error } = await supabaseAdmin
    .from("responses")
    .insert({
      questionnaire_id: q.id,
      creator_id: q.created_by,
      session_token: sessionToken,
      meta: {},
    })
    .select("id, session_token")
    .single();
  if (error) throw new FlowError(`Insert into responses failed: ${error.message}`, 500);
  if (!resp?.id) throw new FlowError("Insert into responses returned no row.", 500);

  return { responseId: resp.id, sessionToken: resp.session_token };
}

async function loadOpenResponse(responseId: string, sessionToken: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: resp, error } = await supabaseAdmin
    .from("responses")
    .select("id, status, questionnaire_id, questionnaires!inner(status)")
    .eq("id", responseId)
    .eq("session_token", sessionToken)
    .maybeSingle();
  if (error) throw new FlowError(`Response lookup failed: ${error.message}`, 500);
  if (!resp) throw new FlowError("Response record not found for that session.", 404);
  return resp as any;
}

export async function saveAnswer(opts: {
  responseId: string;
  sessionToken: string;
  questionId: string;
  value?: unknown;
}) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const resp = await loadOpenResponse(opts.responseId, opts.sessionToken);
  if (resp.status === "completed") throw new FlowError("Already submitted.", 403);
  if (resp.questionnaires?.status !== "open") throw new FlowError("Questionnaire is closed.", 403);

  const { data: link, error: linkErr } = await supabaseAdmin
    .from("questionnaire_questions")
    .select("questionnaire_id")
    .eq("questionnaire_id", resp.questionnaire_id)
    .eq("question_id", opts.questionId)
    .maybeSingle();
  if (linkErr) throw new FlowError(`Question lookup failed: ${linkErr.message}`, 500);
  if (!link) throw new FlowError("Question is not part of this questionnaire.", 400);

  const { error } = await supabaseAdmin.from("response_answers").upsert(
    {
      response_id: opts.responseId,
      question_id: opts.questionId,
      value: opts.value as any,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "response_id,question_id" },
  );
  if (error) throw new FlowError(`Saving answer failed: ${error.message}`, 500);
  return { ok: true as const };
}

export async function submitResponse(responseId: string, sessionToken: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const resp = await loadOpenResponse(responseId, sessionToken);
  if (resp.status === "completed") return { ok: true as const, already: true };
  if (resp.questionnaires?.status !== "open") throw new FlowError("Questionnaire is closed.", 403);

  const { error } = await supabaseAdmin
    .from("responses")
    .update({ status: "completed", completed_at: new Date().toISOString() })
    .eq("id", responseId);
  if (error) throw new FlowError(`Completing response failed: ${error.message}`, 500);
  return { ok: true as const };
}

export function flowErrorResponse(e: unknown) {
  const status = e instanceof FlowError ? e.status : 500;
  const message = e instanceof Error ? e.message : "Unexpected error";
  return Response.json({ error: message }, { status });
}
