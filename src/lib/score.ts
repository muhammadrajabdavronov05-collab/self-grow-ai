// Shared score normalization + validation used by the AI report generator (server)
// and the report UI (client). Single source of truth so text, numbers, progress
// bars, charts and rankings always agree.

export type ScoreBand =
  | "Exceptional"
  | "Strong"
  | "Average"
  | "Needs Improvement"
  | "Weak"
  | "Critical Weakness";

export const SCORE_BANDS: Array<{ band: ScoreBand; min: number; max: number }> = [
  { band: "Exceptional", min: 90, max: 100 },
  { band: "Strong", min: 75, max: 89 },
  { band: "Average", min: 60, max: 74 },
  { band: "Needs Improvement", min: 40, max: 59 },
  { band: "Weak", min: 20, max: 39 },
  { band: "Critical Weakness", min: 0, max: 19 },
];

export function bandForScore(score: number): ScoreBand {
  const s = normalizeScore(score);
  return SCORE_BANDS.find((b) => s >= b.min && s <= b.max)!.band;
}

/**
 * Normalize any incoming score to an integer 0-100.
 * Safety fallback: a value of 1-10 is assumed to be a 10-point scale and
 * multiplied by 10 (9 -> 90, 8 -> 80). 0 stays 0.
 */
export function normalizeScore(raw: unknown): number {
  const n = typeof raw === "number" ? raw : Number(String(raw ?? "").replace(/[^\d.-]/g, ""));
  if (!Number.isFinite(n)) return 0;
  let v = n;
  if (v > 0 && v <= 10) v = v * 10; // 10-point scale fallback
  v = Math.round(v);
  return Math.min(100, Math.max(0, v));
}

/** Keywords in a written explanation that pin the score to a band range. */
const TEXT_RULES: Array<{ re: RegExp; min: number; max: number; label: string }> = [
  { re: /\bcritical(ly)?\b|\bseverely underdeveloped\b/i, min: 0, max: 19, label: "critical" },
  { re: /\bexceptional\b|\boutstanding\b|\bworld[- ]class\b/i, min: 90, max: 100, label: "exceptional" },
  { re: /\bweak\b|\bpoor\b/i, min: 0, max: 39, label: "weak" },
  { re: /\bstrong\b|\bhighly effective\b/i, min: 75, max: 100, label: "strong" },
  { re: /\baverage\b|\bmoderate\b|\badequate\b/i, min: 40, max: 79, label: "average" },
  { re: /\bneeds improvement\b|\bunderdeveloped\b/i, min: 20, max: 59, label: "needs improvement" },
];

/**
 * Returns a mismatch description when the written explanation contradicts the
 * numeric score, otherwise null.
 */
export function scoreTextMismatch(score: number, text?: string | null): string | null {
  if (!text) return null;
  const s = normalizeScore(score);
  for (const rule of TEXT_RULES) {
    if (rule.re.test(text)) {
      if (s < rule.min || s > rule.max) {
        return `score ${s} contradicts "${rule.label}" wording (expected ${rule.min}-${rule.max})`;
      }
      return null; // first matching rule wins
    }
  }
  return null;
}

export type ScoreIssue = { path: string; issue: string };

function checkOne(path: string, raw: unknown, text: unknown, issues: ScoreIssue[]) {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n)) {
    issues.push({ path, issue: "score is missing or not a number" });
    return;
  }
  if (!Number.isInteger(n)) issues.push({ path, issue: `score ${n} is not an integer` });
  if (n < 0) issues.push({ path, issue: `score ${n} is below 0` });
  if (n > 100) issues.push({ path, issue: `score ${n} is above 100` });
  if (n > 0 && n <= 10) issues.push({ path, issue: `score ${n} looks like a 1-10 scale value` });
  const mismatch = scoreTextMismatch(n, typeof text === "string" ? text : null);
  if (mismatch) issues.push({ path, issue: mismatch });
}

/** Validate every score-bearing field of an AI report payload. */
export function validateReportScores(ai: any): ScoreIssue[] {
  const issues: ScoreIssue[] = [];
  const comps: any[] = Array.isArray(ai?.core_competencies) ? ai.core_competencies : [];
  comps.forEach((c, i) =>
    checkOne(`core_competencies[${i}] (${c?.name ?? "?"})`, c?.score, c?.interpretation, issues),
  );
  const ei = ai?.emotional_intelligence;
  if (ei) {
    for (const k of ["self_awareness", "self_regulation", "motivation", "empathy", "social_skill"]) {
      if (ei[k]) checkOne(`emotional_intelligence.${k}`, ei[k].score, ei[k].note, issues);
    }
  }
  if (ai?.trust_reliability) {
    checkOne("trust_reliability", ai.trust_reliability.score, ai.trust_reliability.summary, issues);
  }
  return issues;
}

/** Clamp/normalize every score in place so the UI always renders 0-100 integers. */
export function normalizeReportScores<T>(ai: T): T {
  const a: any = ai;
  if (!a || typeof a !== "object") return ai;
  if (Array.isArray(a.core_competencies)) {
    a.core_competencies = a.core_competencies.map((c: any) => ({ ...c, score: normalizeScore(c?.score) }));
  }
  if (a.emotional_intelligence) {
    for (const k of ["self_awareness", "self_regulation", "motivation", "empathy", "social_skill"]) {
      if (a.emotional_intelligence[k]) {
        a.emotional_intelligence[k] = {
          ...a.emotional_intelligence[k],
          score: normalizeScore(a.emotional_intelligence[k].score),
        };
      }
    }
  }
  if (a.trust_reliability) {
    a.trust_reliability = { ...a.trust_reliability, score: normalizeScore(a.trust_reliability.score) };
  }
  return a;
}
