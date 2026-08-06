import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const getDeveloperSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { requireAdminUser, loadDeveloperSettings } = await import("./simulator-guard.server");
    await requireAdminUser(context);
    return loadDeveloperSettings();
  });

export const setSimulatorEnabled = createServerFn({ method: "POST" })
  .inputValidator((d: { enabled: boolean }) => ({ enabled: Boolean(d.enabled) }))
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    const { requireAdminUser } = await import("./simulator-guard.server");
    const { saveSimulatorEnabled } = await import("./simulator.server");
    await requireAdminUser(context);
    return saveSimulatorEnabled(data.enabled);
  });

export const runSimulation = createServerFn({ method: "POST" })
  .inputValidator((d: {
    target: string;
    count: number;
    rating: number;
    seed?: string;
  }) => ({
    target: String(d.target ?? "").trim(),
    count: Math.min(100, Math.max(1, Math.round(Number(d.count) || 1))),
    rating: Math.min(20, Math.max(1, Math.round(Number(d.rating) || 10))),
    seed: String(d.seed ?? "").slice(0, 300),
  }))
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    const { requireAdminUser, requireSimulatorEnabled, currentOrigin } = await import(
      "./simulator-guard.server"
    );
    const {
      resolveQuestionnaire,
      loadQuestions,
      buildPersonaProfile,
      generateRespondentAnswers,
      submitSimulatedResponse,
    } = await import("./simulator.server");

    await requireAdminUser(context);
    await requireSimulatorEnabled();

    if (!data.target) throw new Error("Provide a questionnaire link or ID.");
    const q = await resolveQuestionnaire(data.target);
    if (q.status !== "open") throw new Error("That questionnaire is closed — reopen it first.");
    const questions = await loadQuestions(q.id);
    if (questions.length === 0) throw new Error("That questionnaire has no questions.");

    const profile = await buildPersonaProfile({
      title: q.title,
      rating: data.rating,
      seed: data.seed,
    });

    const origin = currentOrigin();
    let submitted = 0;
    const errors: string[] = [];

    for (let i = 0; i < data.count; i++) {
      try {
        const answers = await generateRespondentAnswers({
          profile,
          questions,
          rating: data.rating,
          seed: data.seed,
          index: i,
          total: data.count,
        });
        console.log("[simulator] respondent generated", {
          index: i + 1,
          answers: Object.keys(answers).length,
        });
        const responseId = await submitSimulatedResponse({ origin, token: q.share_token, answers });
        console.log("[simulator] responseId returned", { index: i + 1, responseId });
        submitted += 1;
      } catch (e) {
        const message = (e as Error)?.message ?? String(e);
        console.error("[simulator] respondent failed", { index: i + 1, message });
        errors.push(`Respondent ${i + 1}: ${message}`);
      }
    }

    return {
      questionnaire: { id: q.id, title: q.title },
      requested: data.count,
      submitted,
      questions: questions.length,
      errors: errors.slice(0, 5),
    };
  });