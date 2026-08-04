// Server-only Stripe helpers. Uses the Stripe REST API directly (Worker friendly).
// The secret key is never exposed to the client.

export type PaymentSettings = {
  id: string;
  payment_enabled: boolean;
  payment_required: boolean;
  stripe_mode: string;
  report_price: number;
  currency: string;
  free_reports: number;
  discount_percent: number;
};

const STRIPE_API = "https://api.stripe.com/v1";

function secretKey(): string {
  const key = process.env["STRIPE_SECRET_KEY"];
  if (!key) throw new Error("Stripe is not configured yet. Add the Stripe secret key in the backend settings.");
  return key;
}

/** Guardrail: while the app runs in test mode we refuse live keys. */
export function assertModeMatchesKey(mode: string) {
  const key = secretKey();
  const isTestKey = key.startsWith("sk_test_") || key.startsWith("rk_test_");
  if (mode === "test" && !isTestKey) {
    throw new Error("Payment settings are in Test mode but a live Stripe key is configured.");
  }
  if (mode === "live" && isTestKey) {
    throw new Error("Payment settings are in Live mode but a test Stripe key is configured.");
  }
}

function encode(obj: Record<string, unknown>, prefix = ""): string[] {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object" && !Array.isArray(v)) {
      parts.push(...encode(v as Record<string, unknown>, key));
    } else if (Array.isArray(v)) {
      v.forEach((item, i) => {
        if (typeof item === "object" && item !== null) {
          parts.push(...encode(item as Record<string, unknown>, `${key}[${i}]`));
        } else {
          parts.push(`${encodeURIComponent(`${key}[${i}]`)}=${encodeURIComponent(String(item))}`);
        }
      });
    } else {
      parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
    }
  }
  return parts;
}

async function stripeRequest<T>(
  path: string,
  init: { method: "GET" | "POST"; body?: Record<string, unknown> },
): Promise<T> {
  const res = await fetch(`${STRIPE_API}${path}`, {
    method: init.method,
    headers: {
      Authorization: `Bearer ${secretKey()}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: init.body ? encode(init.body).join("&") : undefined,
  });
  const json: any = await res.json();
  if (!res.ok) {
    throw new Error(json?.error?.message ?? `Stripe request failed (${res.status})`);
  }
  return json as T;
}

/** Zero-decimal currencies must not be multiplied by 100. */
const ZERO_DECIMAL = new Set([
  "BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF",
]);

export function toMinorUnits(amount: number, currency: string): number {
  const cur = currency.toUpperCase();
  return ZERO_DECIMAL.has(cur) ? Math.round(amount) : Math.round(amount * 100);
}

/** Always read pricing from the database — never hardcode it. */
export async function loadPaymentSettings(supabaseAdmin: any): Promise<PaymentSettings> {
  const { data, error } = await supabaseAdmin
    .from("payment_settings")
    .select("*")
    .eq("singleton", true)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Payment settings are missing.");
  return {
    id: data.id,
    payment_enabled: !!data.payment_enabled,
    payment_required: !!data.payment_required,
    stripe_mode: data.stripe_mode ?? "test",
    report_price: Number(data.report_price ?? 0),
    currency: (data.currency ?? "USD").toUpperCase(),
    free_reports: Math.max(0, Number(data.free_reports ?? 0)),
    discount_percent: Math.min(100, Math.max(0, Number(data.discount_percent ?? 0))),
  };
}

export function effectivePrice(s: PaymentSettings): number {
  const discounted = s.report_price * (1 - s.discount_percent / 100);
  return Math.max(0, Math.round(discounted * 100) / 100);
}

/** How many reports this user has already paid for (used for the free-reports allowance). */
export async function countPaidReports(supabaseAdmin: any, userId: string): Promise<number> {
  const { count } = await supabaseAdmin
    .from("payments")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("status", "paid");
  return count ?? 0;
}

/**
 * Decides whether this questionnaire's report requires a Stripe payment right now.
 * Reads everything from the database so admins can change it without a redeploy.
 */
export async function resolveCharge(
  supabaseAdmin: any,
  userId: string,
  questionnaire: { payment_status?: string | null },
): Promise<
  | { required: false; reason: "disabled" | "not_required" | "already_paid" | "free_allowance" | "zero_price"; settings: PaymentSettings }
  | { required: true; amount: number; currency: string; settings: PaymentSettings }
> {
  const settings = await loadPaymentSettings(supabaseAdmin);
  if (questionnaire.payment_status === "paid") return { required: false, reason: "already_paid", settings };
  if (!settings.payment_enabled) return { required: false, reason: "disabled", settings };
  if (!settings.payment_required) return { required: false, reason: "not_required", settings };
  if (settings.free_reports > 0) {
    const used = await countPaidReports(supabaseAdmin, userId);
    if (used < settings.free_reports) return { required: false, reason: "free_allowance", settings };
  }
  const amount = effectivePrice(settings);
  if (amount <= 0) return { required: false, reason: "zero_price", settings };
  return { required: true, amount, currency: settings.currency, settings };
}

export type StripeSession = {
  id: string;
  url: string | null;
  payment_status: string;
  status: string;
  amount_total: number | null;
  currency: string | null;
  payment_intent: string | null;
  metadata?: Record<string, string>;
};

export async function createCheckoutSession(args: {
  amount: number;
  currency: string;
  productName: string;
  successUrl: string;
  cancelUrl: string;
  metadata: Record<string, string>;
  customerEmail?: string | null;
}): Promise<StripeSession> {
  return stripeRequest<StripeSession>("/checkout/sessions", {
    method: "POST",
    body: {
      mode: "payment",
      success_url: args.successUrl,
      cancel_url: args.cancelUrl,
      allow_promotion_codes: true,
      customer_email: args.customerEmail ?? undefined,
      metadata: args.metadata,
      payment_intent_data: { metadata: args.metadata },
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: args.currency.toLowerCase(),
            unit_amount: toMinorUnits(args.amount, args.currency),
            product_data: { name: args.productName },
          },
        },
      ],
    },
  });
}

export async function retrieveCheckoutSession(sessionId: string): Promise<StripeSession> {
  return stripeRequest<StripeSession>(`/checkout/sessions/${encodeURIComponent(sessionId)}`, { method: "GET" });
}

/**
 * Marks a payment paid (idempotent) and unlocks + generates the AI report.
 * Only ever called after Stripe itself confirms the payment.
 */
export async function fulfillPaidSession(supabaseAdmin: any, session: StripeSession) {
  const { data: payment } = await supabaseAdmin
    .from("payments")
    .select("*")
    .eq("stripe_session_id", session.id)
    .maybeSingle();
  if (!payment) throw new Error("Payment record not found for this checkout session.");

  if (payment.status !== "paid") {
    await supabaseAdmin
      .from("payments")
      .update({
        status: "paid",
        paid_at: new Date().toISOString(),
        stripe_payment_intent_id:
          typeof session.payment_intent === "string" ? session.payment_intent : payment.stripe_payment_intent_id,
      })
      .eq("id", payment.id);
  }

  const questionnaireId = payment.questionnaire_id as string;
  const { data: q } = await supabaseAdmin
    .from("questionnaires")
    .select("id, status, payment_status")
    .eq("id", questionnaireId)
    .maybeSingle();
  if (!q) return { ok: true, questionnaireId };

  const patch: Record<string, unknown> = { payment_status: "paid" };
  if (q.status !== "closed") {
    patch["status"] = "closed";
    patch["closed_at"] = new Date().toISOString();
  }
  await supabaseAdmin.from("questionnaires").update(patch).eq("id", questionnaireId);

  const { data: existing } = await supabaseAdmin
    .from("aggregate_reports")
    .select("questionnaire_id")
    .eq("questionnaire_id", questionnaireId)
    .maybeSingle();
  if (!existing) {
    const { generateAggregateReport } = await import("./ai-report.server");
    await generateAggregateReport(questionnaireId);
  }
  return { ok: true, questionnaireId };
}

export async function markPaymentFailed(supabaseAdmin: any, sessionId: string, reason?: string) {
  await supabaseAdmin
    .from("payments")
    .update({ status: "failed", meta: reason ? { reason } : {} })
    .eq("stripe_session_id", sessionId)
    .neq("status", "paid");
}