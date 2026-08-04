import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function isAdmin(ctx: { supabase: any; userId: string }): Promise<boolean> {
  const { data } = await ctx.supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", ctx.userId)
    .eq("role", "admin")
    .maybeSingle();
  return !!data;
}

async function requireManager(ctx: { supabase: any; userId: string }, questionnaireId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: q, error } = await supabaseAdmin
    .from("questionnaires")
    .select("id, title, status, payment_status, assigned_to, created_by, min_required_responses")
    .eq("id", questionnaireId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!q) throw new Error("Questionnaire not found.");
  const admin = await isAdmin(ctx);
  if (!admin && q.assigned_to !== ctx.userId) throw new Error("You don't have access to this questionnaire.");
  return { q, admin, supabaseAdmin };
}

function safeOrigin(origin: string | undefined | null): string {
  const fallback = "https://self-grow-ai.lovable.app";
  if (!origin) return fallback;
  try {
    const u = new URL(origin);
    if (u.protocol !== "http:" && u.protocol !== "https:") return fallback;
    return u.origin;
  } catch {
    return fallback;
  }
}

// ---------- settings ----------

export const getPaymentSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { loadPaymentSettings, effectivePrice } = await import("./stripe.server");
    const settings = await loadPaymentSettings(supabaseAdmin);
    const stripeConfigured = !!process.env["STRIPE_SECRET_KEY"];
    let paidReports = 0;
    if (settings.free_reports > 0) {
      const { countPaidReports } = await import("./stripe.server");
      paidReports = await countPaidReports(supabaseAdmin, context.userId);
    }
    return {
      settings,
      price: effectivePrice(settings),
      stripeConfigured,
      freeRemaining: Math.max(0, settings.free_reports - paidReports),
    };
  });

export const updatePaymentSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      paymentEnabled: boolean;
      paymentRequired: boolean;
      stripeMode: "test" | "live";
      reportPrice: number;
      currency: string;
      freeReports: number;
      discountPercent: number;
    }) => d,
  )
  .handler(async ({ data, context }) => {
    if (!(await isAdmin(context))) throw new Error("Forbidden: admin only");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (data.stripeMode !== "test" && data.stripeMode !== "live") throw new Error("Invalid Stripe mode.");
    if (data.stripeMode === "live") throw new Error("Live mode is not available yet — Stripe is configured for Test mode.");
    const price = Number(data.reportPrice);
    if (!Number.isFinite(price) || price < 0) throw new Error("Enter a valid report price.");
    const currency = String(data.currency || "USD").toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) throw new Error("Currency must be a 3-letter code (e.g. USD).");
    const { error } = await supabaseAdmin
      .from("payment_settings")
      .update({
        payment_enabled: !!data.paymentEnabled,
        payment_required: !!data.paymentRequired,
        stripe_mode: data.stripeMode,
        report_price: Math.round(price * 100) / 100,
        currency,
        free_reports: Math.max(0, Math.floor(Number(data.freeReports) || 0)),
        discount_percent: Math.min(100, Math.max(0, Math.floor(Number(data.discountPercent) || 0))),
      })
      .eq("singleton", true);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ---------- checkout ----------

export const startReportCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { questionnaireId: string; origin?: string }) => d)
  .handler(async ({ data, context }) => {
    const { q, supabaseAdmin } = await requireManager(context, data.questionnaireId);
    const {
      resolveCharge,
      assertModeMatchesKey,
      createCheckoutSession,
      fulfillPaidSession,
    } = await import("./stripe.server");

    // Minimum completed responses must be reached first.
    const minRequired = Math.max(0, Number((q as any).min_required_responses ?? 0));
    if (minRequired > 0) {
      const { count } = await supabaseAdmin
        .from("responses")
        .select("id", { count: "exact", head: true })
        .eq("questionnaire_id", q.id)
        .eq("status", "completed");
      if ((count ?? 0) < minRequired) {
        throw new Error(
          `This questionnaire needs at least ${minRequired} completed responses before the AI report can be generated (currently ${count ?? 0}).`,
        );
      }
    }

    const charge = await resolveCharge(supabaseAdmin, context.userId, q);

    // No payment needed → unlock and generate the report immediately.
    if (!charge.required) {
      const patch: {
        payment_status: string;
        status?: "closed";
        closed_at?: string;
      } = { payment_status: "paid" };
      if (q.status !== "closed") {
        patch["status"] = "closed" as const;
        patch["closed_at"] = new Date().toISOString();
      }
      await supabaseAdmin.from("questionnaires").update(patch).eq("id", q.id);
      const { data: existing } = await supabaseAdmin
        .from("aggregate_reports")
        .select("questionnaire_id")
        .eq("questionnaire_id", q.id)
        .maybeSingle();
      if (!existing) {
        const { generateAggregateReport } = await import("./ai-report.server");
        await generateAggregateReport(q.id);
      }
      return { paid: true as const, reason: charge.reason, url: null };
    }

    assertModeMatchesKey(charge.settings.stripe_mode);

    const origin = safeOrigin(data.origin);
    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("email")
      .eq("id", context.userId)
      .maybeSingle();

    const session = await createCheckoutSession({
      amount: charge.amount,
      currency: charge.currency,
      productName: `AI report — ${q.title}`,
      successUrl: `${origin}/dashboard?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${origin}/dashboard?checkout=cancelled&session_id={CHECKOUT_SESSION_ID}`,
      metadata: { questionnaire_id: q.id, user_id: context.userId },
      customerEmail: profile?.email ?? null,
    });

    const { error: insErr } = await supabaseAdmin.from("payments").insert({
      user_id: context.userId,
      questionnaire_id: q.id,
      amount: charge.amount,
      currency: charge.currency,
      stripe_session_id: session.id,
      stripe_mode: charge.settings.stripe_mode,
      status: "pending",
    });
    if (insErr) throw new Error(insErr.message);

    // Stripe may already report it as paid for zero-cost edge cases.
    if (session.payment_status === "paid") {
      await fulfillPaidSession(supabaseAdmin, session);
      return { paid: true as const, reason: "already_paid" as const, url: null };
    }

    if (!session.url) throw new Error("Stripe did not return a checkout URL.");
    return { paid: false as const, url: session.url, sessionId: session.id };
  });

export const confirmCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { sessionId: string }) => d)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: payment } = await supabaseAdmin
      .from("payments")
      .select("id, user_id, questionnaire_id, status")
      .eq("stripe_session_id", data.sessionId)
      .maybeSingle();
    if (!payment) throw new Error("Payment record not found.");
    if (payment.user_id !== context.userId && !(await isAdmin(context))) {
      throw new Error("You don't have access to this payment.");
    }
    if (payment.status === "paid") {
      return { status: "paid" as const, questionnaireId: payment.questionnaire_id };
    }

    const { retrieveCheckoutSession, fulfillPaidSession, markPaymentFailed } = await import("./stripe.server");
    const session = await retrieveCheckoutSession(data.sessionId);
    if (session.payment_status === "paid") {
      await fulfillPaidSession(supabaseAdmin, session);
      return { status: "paid" as const, questionnaireId: payment.questionnaire_id };
    }
    if (session.status === "expired") {
      await markPaymentFailed(supabaseAdmin, data.sessionId, "Checkout session expired");
      return { status: "failed" as const, questionnaireId: payment.questionnaire_id };
    }
    return { status: "pending" as const, questionnaireId: payment.questionnaire_id };
  });

export const listMyPayments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("payments")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw new Error(error.message);
    return { payments: data ?? [] };
  });

export const adminListPayments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    if (!(await isAdmin(context))) throw new Error("Forbidden: admin only");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("payments")
      .select("*, questionnaires(title), profiles:user_id(email, full_name)")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw new Error(error.message);
    return { payments: data ?? [] };
  });