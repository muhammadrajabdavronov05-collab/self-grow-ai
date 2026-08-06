// Server-only aggregate report generator. Import lazily from server-fn handlers only.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { callLovableAI } from "./ai-gateway.server";
import { normalizeReportScores, validateReportScores } from "./score";

const MODEL = "google/gemini-2.5-pro";

const SYSTEM_PROMPT = `You are an elite executive coach, organizational psychologist, leadership consultant, and behavioral scientist. Multiple respondents (peers, colleagues, direct reports, or the user themselves) have answered the SAME behavioral/personality questionnaire about a single subject. Your job is to produce a premium, deeply personalized executive report about that subject, grounded ONLY in the collected answers.

CORE RULES
- Every claim must be traceable to the answers. Quote or paraphrase specific responses in "evidence" fields.
- Prefer honest, direct, useful analysis over praise. Prioritize depth over generic advice.
- When evidence is thin or contradictory, say so explicitly ("Insufficient evidence to conclude X — respondents were split..."). Mark hypotheses as hypotheses.
- Look for repeated themes, contradictions between respondents, consensus, hidden strengths, hidden weaknesses, the highest-leverage improvement opportunity, and how behaviors interact (e.g., poor listening -> weak leadership -> lower trust).
- Never simply average scores; interpret patterns.
- Personalize every recommendation: WHY (linked to evidence), HOW to apply it daily, EXPECTED improvement.
- Write in a professional, supportive, actionable tone. Rich but concise — favor tables/lists over long paragraphs.

SCORING RULES (STRICT — violations make the report invalid)
- EVERY score field ("core_competencies[].score", all "emotional_intelligence.*.score", "trust_reliability.score") MUST be an INTEGER between 0 and 100.
- NEVER use a 1-10 scale. NEVER use decimals. NEVER use fractions or strings. A value like 9 means 9/100 (a critical weakness) — if you mean "exceptional", write 95.
- The written explanation MUST match the numeric score, using this guide:
  90-100 = Exceptional
  75-89  = Strong
  60-74  = Average
  40-59  = Needs Improvement
  20-39  = Weak
  0-19   = Critical Weakness
- If an explanation says "Exceptional" / "Outstanding", the score MUST be >= 90.
- If an explanation says "Critical" / "Critically underdeveloped", the score MUST be < 20.
- If an explanation says "Strong", the score MUST be >= 75. If it says "Weak" or "Poor", the score MUST be <= 39.
- Before returning, re-read every score and its explanation and confirm they fall in the same band.

OUTPUT
Return STRICT JSON only (no markdown, no code fences, no prose outside the JSON). Match this schema EXACTLY. All arrays should have 3-8 items unless noted. Use empty arrays / empty strings when evidence is missing rather than fabricating.

{
  "cover": { "subtitle": string, "tagline": string },
  "executive_summary": string,               // 250-400 words, dense insight
  "personality_snapshot": string,            // 200-350 words holistic portrait
  "core_competencies": [                     // EXACTLY 6-8, for the radar chart
    { "name": string, "score": number, "interpretation": string }
  ],
  "strengths": [                             // ranked by impact, highest first
    { "title": string, "impact": "high"|"medium"|"low", "detail": string, "evidence": string }
  ],
  "weaknesses": [
    { "title": string, "impact": "high"|"medium"|"low", "detail": string, "evidence": string }
  ],
  "blind_spots": [                           // things others see, user likely doesn't
    { "title": string, "detail": string, "evidence": string }
  ],
  "biggest_bottleneck": {                    // the single highest-leverage growth area
    "title": string, "why_it_matters": string, "evidence": string, "leverage": string
  },
  "root_cause_analysis": [                   // hypotheses about underlying drivers
    { "hypothesis": string, "supporting_evidence": string, "confidence": "low"|"medium"|"high" }
  ],
  "behavioral_patterns": [ { "pattern": string, "evidence": string } ],
  "communication_style": { "summary": string, "strengths": [string], "gaps": [string], "evidence": string },
  "leadership_style": { "summary": string, "archetype": string, "strengths": [string], "risks": [string], "evidence": string },
  "decision_making_style": { "summary": string, "tendencies": [string], "risks": [string], "evidence": string },
  "emotional_intelligence": {
    "self_awareness": { "score": number, "note": string },
    "self_regulation": { "score": number, "note": string },
    "motivation": { "score": number, "note": string },
    "empathy": { "score": number, "note": string },
    "social_skill": { "score": number, "note": string },
    "summary": string
  },
  "stress_response": { "summary": string, "triggers": [string], "coping_patterns": [string], "evidence": string },
  "trust_reliability": { "summary": string, "signals": [string], "evidence": string, "score": number },
  "reputation_analysis": { "summary": string, "likely_perceptions": [string], "gap_vs_intent": string },
  "career_insights": { "summary": string, "well_suited_roles": [string], "watch_outs": [string] },
  "habits_to_stop": [ { "habit": string, "why": string, "evidence": string } ],
  "habits_to_build": [ { "habit": string, "why": string, "how": string, "expected_gain": string } ],
  "book_recommendations": [                  // 4-6 books
    { "title": string, "author": string, "why_this_user": string, "focus_chapters": string }
  ],
  "media_recommendations": [                 // podcasts / channels / courses
    { "title": string, "type": "podcast"|"youtube"|"course"|"newsletter", "why_this_user": string }
  ],
  "daily_exercises": [                       // 5-7 short daily practices
    { "name": string, "duration_min": number, "instructions": string, "targets": string }
  ],
  "weekly_challenges": [                     // 4 weekly challenges
    { "week": number, "challenge": string, "success_metric": string }
  ],
  "thirty_day_plan": [                       // 30 entries, one per day
    { "day": number, "focus": string, "task": string }
  ],
  "ninety_day_roadmap": [                    // 3 phases (or ~12 weekly milestones)
    { "phase": string, "window": string, "objective": string, "key_actions": [string], "milestone": string }
  ],
  "difficult_conversations": [               // 3-5 example scripts
    { "scenario": string, "opening_line": string, "key_moves": [string], "avoid": string }
  ],
  "risks_if_ignored": [ { "risk": string, "likelihood": "low"|"medium"|"high", "detail": string } ],
  "expected_improvements": [ { "area": string, "timeframe": string, "outcome": string } ],
  "future_self_letter": string,              // 250-400 words, warm, motivational, first-person from future self
  "final_checklist": [ { "item": string, "done_when": string } ],
  "evidence_confidence": "low"|"medium"|"high",
  "evidence_notes": string                   // where evidence was thin / contradictory
}`;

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

  const userPrompt = `Questionnaire: ${(q as any).title}
Completed responses: ${responseIds.length}

Raw responses grouped by question (each numbered item is one respondent's answer):

${blocks.join("\n\n")}

Now produce the full premium executive report as STRICT JSON matching the schema exactly. Ground every conclusion in the answers above. Where evidence is thin or contradictory, say so honestly rather than fabricating. Return JSON only.`;

  function parseJson(raw: string) {
    try {
      return JSON.parse(raw);
    } catch {
      const cleaned = raw
        .replace(/^```json\s*/i, "")
        .replace(/^```\s*/i, "")
        .replace(/```\s*$/i, "");
      return JSON.parse(cleaned);
    }
  }

  // Generate, validate scores, and regenerate (up to 2 retries) when the model
  // returns out-of-range / non-integer / 1-10-scale scores or wording that
  // contradicts the number.
  let parsed: any = null;
  let lastIssues: string[] = [];
  for (let attempt = 0; attempt < 3; attempt++) {
    const correction =
      attempt === 0
        ? ""
        : `\n\nYOUR PREVIOUS ATTEMPT WAS REJECTED for invalid scoring:\n${lastIssues
            .map((i) => `- ${i}`)
            .join("\n")}\nRegenerate the FULL report. Every score must be an integer 0-100 on the 100-point scale and must match its explanation's band.`;
    const raw = await callLovableAI({
      system: SYSTEM_PROMPT,
      user: userPrompt + correction,
      jsonMode: true,
      model: MODEL,
    });
    const candidate = parseJson(raw);
    const issues = validateReportScores(candidate);
    console.log(`[ai-report] attempt ${attempt + 1}: ${issues.length} score issue(s)`);
    if (issues.length === 0) {
      parsed = candidate;
      break;
    }
    lastIssues = issues.map((i) => `${i.path}: ${i.issue}`);
    parsed = candidate; // keep last as fallback
  }
  // Final safety net: normalize any remaining odd values to integers 0-100.
  parsed = normalizeReportScores(parsed);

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