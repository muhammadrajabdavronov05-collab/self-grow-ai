// Server-only helpers for the internal AI Response Simulator (Developer Tools).
// Not imported by client code.
import { callLovableAI } from "./ai-gateway.server";

export type SimQuestion = {
  id: string;
  prompt: string;
  type: string;
  options: any;
};

export async function loadDeveloperSettings() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await (supabaseAdmin as any)
    .from("developer_settings")
    .select("simulator_enabled, updated_at")
    .eq("id", 1)
    .maybeSingle();
  return {
    simulator_enabled: Boolean(data?.simulator_enabled),
    updated_at: data?.updated_at ?? null,
  };
}

export async function saveSimulatorEnabled(enabled: boolean) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await (supabaseAdmin as any)
    .from("developer_settings")
    .upsert({ id: 1, simulator_enabled: enabled }, { onConflict: "id" });
  if (error) throw new Error(error.message);
  return { simulator_enabled: enabled };
}

// Accepts a full share link, a bare share token, or a questionnaire UUID.
export async function resolveQuestionnaire(input: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const raw = input.trim();
  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  let token: string | null = null;
  let id: string | null = null;

  if (uuidRe.test(raw)) {
    id = raw;
  } else {
    const match = raw.match(/\/q\/([^/?#\s]+)/);
    token = match ? match[1] : raw.replace(/^.*\//, "");
  }

  const query = (supabaseAdmin as any)
    .from("questionnaires")
    .select("id, title, status, share_token");
  const { data: q, error } = id
    ? await query.eq("id", id).maybeSingle()
    : await query.eq("share_token", token).maybeSingle();
  if (error) throw new Error(`Questionnaire lookup failed: ${error.message}`);
  if (!q) throw new Error("Questionnaire not found for that link or ID.");
  if (!q.share_token) throw new Error("This questionnaire has no share link.");
  console.log("[simulator] questionnaire loaded", { id: q.id, status: q.status, title: q.title });
  return q as { id: string; title: string; status: string; share_token: string };
}

export async function loadQuestions(questionnaireId: string): Promise<SimQuestion[]> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await (supabaseAdmin as any)
    .from("questionnaire_questions")
    .select("sort_order, questions(id, prompt, type, options)")
    .eq("questionnaire_id", questionnaireId)
    .order("sort_order");
  if (error) throw new Error(`Loading questions failed: ${error.message}`);
  const rows = data ?? [];
  const questions = rows.map((r: any) => r.questions).filter((q: any) => q && q.id);
  console.log("[simulator] questions loaded", {
    questionnaireId,
    links: rows.length,
    usable: questions.length,
  });
  if (rows.length > 0 && questions.length !== rows.length) {
    console.warn("[simulator] some question records are missing or unreadable", {
      missing: rows.length - questions.length,
    });
  }
  return questions;
}

function ratingGuidance(rating: number) {
  return [
    `Overall person rating: ${rating}/20.`,
    "20 = outstanding person with very few weaknesses; 15 = above average; 10 = average;",
    "5 = noticeable weaknesses; 1 = severe behavioural and interpersonal problems.",
    "Answers in aggregate must clearly reflect this level — neither flatter nor punish beyond it.",
  ].join(" ");
}

// Step 1: one internal personality profile shared by all simulated respondents.
export async function buildPersonaProfile(opts: {
  title: string;
  rating: number;
  seed: string;
}) {
  const content = await callLovableAI({
    jsonMode: true,
    system:
      "You are an organisational psychologist creating a fictional subject profile used for internal software testing. Reply with JSON only.",
    user: `Create a coherent personality profile of the person being assessed by the 360-feedback questionnaire "${opts.title}".
${ratingGuidance(opts.rating)}
Personality seed (respect it as the base personality): ${opts.seed || "none provided — invent something plausible"}.
Return JSON: {"summary": string, "strengths": string[], "weaknesses": string[], "behaviour_patterns": string[], "communication_style": string, "typical_conflicts": string[]}`,
  });
  try {
    return JSON.parse(content);
  } catch {
    return { summary: content };
  }
}

function questionSpec(questions: SimQuestion[]) {
  return questions
    .map((q, i) => {
      const o = q.options ?? {};
      let shape = "";
      switch (q.type) {
        case "likert":
          shape = `integer between ${Number(o.min ?? 1)} and ${Number(o.max ?? 5)}`;
          break;
        case "yes_no":
          shape = "boolean true or false";
          break;
        case "multiple_choice":
          shape = `exactly one of these strings: ${JSON.stringify(o.choices ?? [])}`;
          break;
        case "scenario":
          shape = (o.choices ?? []).length
            ? o.multi
              ? `array of 1-3 strings chosen from: ${JSON.stringify(o.choices)}`
              : `exactly one of these strings: ${JSON.stringify(o.choices)}`
            : "2-4 sentences of free text";
          break;
        case "short_text":
          shape = "one short sentence of free text";
          break;
        default:
          shape = "2-5 sentences of free text";
      }
      return `${i}. [${q.type}] ${q.prompt}\n   answer format: ${shape}`;
    })
    .join("\n");
}

// Step 2: answers for a single independent respondent.
export async function generateRespondentAnswers(opts: {
  profile: unknown;
  questions: SimQuestion[];
  rating: number;
  seed: string;
  index: number;
  total: number;
}): Promise<Record<string, unknown>> {
  const content = await callLovableAI({
    jsonMode: true,
    system:
      "You role-play a single anonymous colleague giving 360-degree feedback about a person. You think independently, may disagree with others, and write like a real human. Reply with JSON only.",
    user: `Subject profile (internal, do not quote verbatim):
${JSON.stringify(opts.profile)}

${ratingGuidance(opts.rating)}
Personality seed: ${opts.seed || "none"}.

You are respondent #${opts.index + 1} of ${opts.total}. Your own viewpoint is unique: you notice some things others miss, you may rate a few areas noticeably higher or lower than average, and your wording, sentence length and tone are your own. Stay internally consistent across all your answers — no contradictions, no random noise, no repetitive templates.

Answer every question below.
${questionSpec(opts.questions)}

Return JSON: {"answers": {"<question index as string>": <answer in the required format>, ...}} covering all ${opts.questions.length} indices.`,
  });
  let parsed: any;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error("Simulator: AI returned unparsable JSON.");
  }
  const answers = parsed?.answers ?? parsed ?? {};
  const out: Record<string, unknown> = {};
  opts.questions.forEach((q, i) => {
    const v = answers[String(i)] ?? answers[i];
    out[q.id] = coerce(q, v);
  });
  return out;
}

function coerce(q: SimQuestion, v: unknown) {
  const o = q.options ?? {};
  if (q.type === "likert") {
    const min = Number(o.min ?? 1);
    const max = Number(o.max ?? 5);
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : Math.round((min + max) / 2);
  }
  if (q.type === "yes_no") {
    if (typeof v === "boolean") return v;
    return String(v).toLowerCase().startsWith("y") || String(v) === "true";
  }
  const choices: string[] = o.choices ?? [];
  if (q.type === "multiple_choice" || (q.type === "scenario" && choices.length)) {
    const multi = q.type === "scenario" && Boolean(o.multi);
    if (multi) {
      const arr = Array.isArray(v) ? v : [v];
      const picked = arr.map(String).filter((x) => choices.includes(x));
      return picked.length ? picked : [choices[0]];
    }
    const s = Array.isArray(v) ? String(v[0]) : String(v ?? "");
    return choices.includes(s) ? s : choices[0];
  }
  return typeof v === "string" ? v : v == null ? "" : JSON.stringify(v);
}

// Step 3: submit through the exact same backend flow real anonymous users use
// (shared response-flow module behind /api/public/response/*). No bypass.
export async function submitSimulatedResponse(opts: {
  origin: string;
  token: string;
  answers: Record<string, unknown>;
}) {
  const { startResponse, saveAnswer, submitResponse } = await import("./response-flow.server");

  const started = await startResponse(opts.token);
  if (!started || typeof started.responseId !== "string" || !started.responseId) {
    console.error("[simulator] start returned no responseId", started);
    throw new Error("Could not create the response record (no responseId returned).");
  }
  const responseId = started.responseId;
  const sessionToken = started.sessionToken;
  if (!sessionToken) {
    console.error("[simulator] start returned no sessionToken", started);
    throw new Error("Could not create the response record (no session token returned).");
  }
  console.log("[simulator] response inserted", { responseId });

  const entries = Object.entries(opts.answers);
  let saved = 0;
  for (const [questionId, value] of entries) {
    try {
      await saveAnswer({ responseId, sessionToken, questionId, value });
      saved += 1;
    } catch (e) {
      console.error("[simulator] answer failed", { responseId, questionId, error: (e as Error).message });
      throw new Error(`Answer for question ${questionId} failed: ${(e as Error).message}`);
    }
  }
  console.log("[simulator] answers saved", { responseId, saved, total: entries.length });

  await submitResponse(responseId, sessionToken);
  console.log("[simulator] response completed", { responseId });
  return responseId;
}