import { beforeEach, describe, expect, it, mock } from "bun:test";

let completed = 5;
let generated = 0;
let countFilters: Array<[string, unknown]> = [];
const questionnaire = { id: "questionnaire-1", assigned_to: "manager-1", status: "open", min_required_responses: 5, payment_status: "unpaid" };

mock.module("@tanstack/react-start", () => ({
  createServerFn: () => {
    const builder = {
      middleware: () => builder,
      inputValidator: () => builder,
      handler: (handler: Function) => handler,
    };
    return builder;
  },
}));
mock.module("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
mock.module("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: (column: string, value: unknown) => {
          if (table === "responses") countFilters.push([column, value]);
          return query;
        },
        maybeSingle: async () => ({ data: questionnaire, error: null }),
        update: () => query,
        then: (resolve: Function) => Promise.resolve({ count: completed, error: null }).then(resolve as any),
      };
      return query;
    },
  },
}));
mock.module("./ai-report.server", () => ({ generateAggregateReport: async () => { generated++; } }));

const { closeQuestionnaire } = await import("./admin.functions");
const invoke = () => (closeQuestionnaire as unknown as Function)({
  data: { questionnaireId: questionnaire.id },
  context: { userId: "manager-1", supabase: { from: () => {
    const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: null }) };
    return query;
  } } },
});

beforeEach(() => { completed = 5; generated = 0; countFilters = []; });
describe("report access without payments", () => {
  it("generates an AI report for a manager even when a legacy questionnaire is unpaid", async () => {
    expect(await invoke()).toEqual({ ok: true });
    expect(generated).toBe(1);
  });
  it("preserves the minimum of 5 completed responses and rejects 4", async () => {
    completed = 4;
    await expect(invoke()).rejects.toThrow("at least 5 completed responses");
    expect(generated).toBe(0);
    expect(countFilters).toContainEqual(["status", "completed"]);
    expect(countFilters).toContainEqual(["questionnaire_id", questionnaire.id]);
  });
});