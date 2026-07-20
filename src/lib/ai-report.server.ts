// Server-only aggregate report generator. Import lazily from server-fn handlers only.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { callLovableAI } from "./ai-gateway.server";

const MODEL = "google/gemini-3-flash-preview";

const SYSTEM_PROMPT = `You are an expert organizational psychologist and behavioral analyst.
You receive the anonymous answers of MANY participants who each completed the same behavioral & personality questionnaire, and you must produce a comprehensive AGGREGATE report about the group as a whole.

Return STRICT JSON matching exactly this shape (no markdown, no commentary, no code fences):

{
  "executive_summary": string,
  "personality_scores": [ { "name": string, "score": number, "note": string } ],
  "top_strengths": [ { "title": string, "detail": string } ],
  "main_weaknesses": [ { "title": string, "impact": string } ],
  "behavioral_patterns": [string],
  "communication_style": string,
  "social_behavior": string,
  "leadership_indicators": string,
  "emotional_intelligence": string,
  "hidden_patterns": [string],
  "risks": [string],
  "recommendations": [string],
  "action_plan": [ { "step": number, "action": string } ],
  "improvement_suggestions": [string],
  "final_conclusion": string
}

Focus on GROUP-level insights: shared traits, majority tendencies, notable minority patterns, disagreements, and outliers. Reference actual answer distributions ("~60% report..."). Never invent facts the answers don't support. Keep tone respectful, direct, and useful.`;

function formatAnswer(a: any): string {
  if (a == null) return "(no answer)";
  if (typeof a === "object" && a && "value" in a) a = (a as any).value;
  if (Array.isArray(a)) return a.join(", ");
  return String(a);
}

export async function generateAggregateReport(questionnaireId: string) {
  const { data: q, error } = await supabaseAdmin
    .from("questionnaires")
    .select("id, title, created_by")
    .eq("id", questionnaireId)
    .single();
  if (error) throw new Error(error.message);

  const { data: qq } = await supabaseAdmin
    .from("questionnaire_questions")
    .select("sort_order, questions(id, prompt, type, options, question_categories(name))")
    .eq("questionnaire_id", questionnaireId)
    .order("sort_order");

  const { data: responses } = await supabaseAdmin
    .from("responses")
    .select("id")
    .eq("questionnaire_id", questionnaireId)
    .eq("status", "completed");

  const responseIds = (responses ?? []).map((r: any) => r.id);
  if (responseIds.length === 0) {
    throw new Error("No completed responses yet — cannot generate an aggregate report.");
  }

  const { data: answers } = await supabaseAdmin
    .from("response_answers")
    .select("response_id, question_id, value")
    .in("response_id", responseIds);

  // Group answers by question
  const byQuestion = new Map<string, any[]>();
  (answers ?? []).forEach((a: any) => {
    const arr = byQuestion.get(a.question_id) ?? [];
    arr.push(a.value);
    byQuestion.set(a.question_id, arr);
  });

  const blocks: string[] = [];
  (qq ?? []).forEach((row: any, i: number) => {
    const question = row.questions;
    const cat = question.question_categories?.name ?? "General";
    const list = byQuestion.get(question.id) ?? [];
    const rendered = list.map((v, idx) => `  ${idx + 1}. ${formatAnswer(v)}`).join("\n");
    blocks.push(
      `Q${i + 1}. [${cat} / ${question.type}] ${question.prompt}\nResponses (${list.length}):\n${rendered || "  (none)"}`,
    );
  });

  const userPrompt = `Questionnaire: ${(q as any).title}\nCompleted responses: ${responseIds.length}\n\n${blocks.join("\n\n")}\n\nProduce the aggregate JSON report now.`;

  const raw = await callLovableAI({
    system: SYSTEM_PROMPT,
    user: userPrompt,
    jsonMode: true,
    model: MODEL,
  });

  let parsed: any;
  try {
    parsed = JSON.parse(raw);
  } catch {
    const cleaned = raw
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/```\s*$/i, "");
    parsed = JSON.parse(cleaned);
  }

  const { error: insertErr } = await supabaseAdmin
    .from("aggregate_reports")
    .upsert(
      {
        questionnaire_id: questionnaireId,
        creator_id: (q as any).created_by,
        ai_json: parsed,
        summary: parsed.executive_summary ?? null,
        model: MODEL,
        response_count: responseIds.length,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "questionnaire_id" },
    );
  if (insertErr) throw new Error(insertErr.message);

  return parsed;
}