// Server-only report generator. Import lazily from server-fn handlers only.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { callLovableAI } from "./ai-gateway.server";

const MODEL = "google/gemini-3-flash-preview";

const SYSTEM_PROMPT = `You are an expert organizational psychologist and behavioral analyst.
You receive one person's answers to a behavioral & personality assessment and produce a comprehensive, personalized report.

Return STRICT JSON matching exactly this shape (no markdown, no commentary, no code fences):

{
  "executive_summary": string,                       // 3-6 sentences, warm, insightful
  "personality_scores": [                            // 6-12 items, scores 0-100
    { "name": string, "score": number, "note": string }
  ],
  "top_strengths": [ { "title": string, "detail": string } ],   // 3-6 items
  "main_weaknesses": [ { "title": string, "impact": string } ], // 3-6 items
  "hidden_patterns": [string],                       // 3-5 short observations
  "blind_spots": [string],                           // 3-5 short observations
  "public_behavior": string,                         // 1-2 paragraphs
  "professional_analysis": {
    "suitable_careers": [string],
    "leadership_potential": string,
    "work_environment": string,
    "learning_style": string
  },
  "emotional_analysis": {
    "stress_response": string,
    "emotional_regulation": string,
    "reaction_to_criticism": string
  },
  "improvement_plan": {
    "daily_habits": [string],
    "weekly_habits": [string],
    "monthly_habits": [string],
    "exercises": [string],
    "resources": [ { "title": string, "type": string } ]
  },
  "thirty_day_challenge": [ { "day": number, "task": string } ],   // exactly 30 items, day 1..30
  "final_conclusion": string                         // motivational, realistic, 4-8 sentences
}

Be specific to this individual — reference their actual answers where appropriate. Never invent facts the answers don't support. Keep tone respectful, direct, and useful.`;

function formatAnswer(q: any, a: any): string {
  if (a == null) return "(not answered)";
  if (typeof a === "object" && a && "value" in a) a = (a as any).value;
  if (Array.isArray(a)) return a.join(", ");
  return String(a);
}

export async function generateReportInternal(assignmentId: string) {
  const { data: assign, error } = await supabaseAdmin
    .from("assignments")
    .select("id, assigned_user_id, questionnaire_id, questionnaires(title)")
    .eq("id", assignmentId)
    .single();
  if (error) throw new Error(error.message);

  const { data: profile } = await supabaseAdmin
    .from("profiles")
    .select("full_name, email")
    .eq("id", (assign as any).assigned_user_id)
    .maybeSingle();

  const { data: qq } = await supabaseAdmin
    .from("questionnaire_questions")
    .select("sort_order, questions(id, prompt, type, options, question_categories(name))")
    .eq("questionnaire_id", (assign as any).questionnaire_id)
    .order("sort_order");

  const { data: answers } = await supabaseAdmin
    .from("answers")
    .select("question_id, value")
    .eq("assignment_id", assignmentId);
  const answerMap = new Map<string, any>();
  (answers ?? []).forEach((a) => answerMap.set(a.question_id, a.value));

  const lines: string[] = [];
  (qq ?? []).forEach((row: any, i: number) => {
    const q = row.questions;
    const cat = q.question_categories?.name ?? "General";
    const ans = formatAnswer(q, answerMap.get(q.id));
    lines.push(`${i + 1}. [${cat} / ${q.type}] ${q.prompt}\n   Answer: ${ans}`);
  });

  const userLine = profile?.full_name
    ? `Respondent: ${profile.full_name}${profile.email ? ` (${profile.email})` : ""}`
    : "Respondent: (anonymous)";
  const title = (assign as any).questionnaires?.title ?? "Behavioral Assessment";

  const userPrompt = `Assessment: ${title}\n${userLine}\n\nQuestions and answers:\n${lines.join("\n\n")}\n\nProduce the JSON report now.`;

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
    // Attempt to strip code fences if the model added any
    const cleaned = raw
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/```\s*$/i, "");
    parsed = JSON.parse(cleaned);
  }

  const { error: insertErr } = await supabaseAdmin
    .from("reports")
    .upsert(
      {
        assignment_id: assignmentId,
        ai_json: parsed,
        summary: parsed.executive_summary ?? null,
        model: MODEL,
      },
      { onConflict: "assignment_id" },
    );
  if (insertErr) throw new Error(insertErr.message);

  return parsed;
}