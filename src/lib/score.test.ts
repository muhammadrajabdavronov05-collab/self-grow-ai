import { describe, expect, it } from "bun:test";
import { bandForScore, normalizeScore, scoreTextMismatch, validateReportScores } from "./score";

const cases = [
  { label: "Exceptional performer", score: 95, text: "Exceptional. Maintains composure under intense pressure.", band: "Exceptional" },
  { label: "Strong performer", score: 82, text: "Strong communicator who influences peers effectively.", band: "Strong" },
  { label: "Average performer", score: 66, text: "Average consistency with moderate follow-through.", band: "Average" },
  { label: "Weak performer", score: 28, text: "Weak delegation; work is frequently reclaimed.", band: "Weak" },
  { label: "Critical performer", score: 12, text: "Critically underdeveloped self-regulation.", band: "Critical Weakness" },
] as const;

describe("score bands", () => {
  for (const c of cases) {
    it(`${c.label} maps to ${c.band} with matching text`, () => {
      expect(bandForScore(c.score)).toBe(c.band);
      expect(scoreTextMismatch(c.score, c.text)).toBeNull();
      expect(validateReportScores({ core_competencies: [{ name: c.label, score: c.score, interpretation: c.text }] })).toEqual([]);
    });
  }
});

describe("10-point fallback", () => {
  it("converts 9/8/7 to percentages", () => {
    expect(normalizeScore(9)).toBe(90);
    expect(normalizeScore(8)).toBe(80);
    expect(normalizeScore(7)).toBe(70);
  });
  it("clamps and rounds", () => {
    expect(normalizeScore(120)).toBe(100);
    expect(normalizeScore(-5)).toBe(0);
    expect(normalizeScore(66.6)).toBe(67);
    expect(normalizeScore(null)).toBe(0);
  });
});

describe("validation flags bad AI output", () => {
  it("flags 9/100 with Exceptional wording", () => {
    const issues = validateReportScores({
      core_competencies: [{ name: "Self Regulation", score: 9, interpretation: "Exceptional. You maintain composure." }],
    });
    expect(issues.length).toBeGreaterThan(0);
  });
  it("flags out-of-range and non-integer", () => {
    expect(validateReportScores({ trust_reliability: { score: 130, summary: "" } }).length).toBeGreaterThan(0);
    expect(validateReportScores({ emotional_intelligence: { empathy: { score: 72.5, note: "" } } }).length).toBeGreaterThan(0);
  });
});
