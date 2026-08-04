import { createFileRoute } from "@tanstack/react-router";

/**
 * Stripe webhook. Optional: the app also confirms payments on return from Checkout.
 * When STRIPE_WEBHOOK_SECRET is configured the signature is verified before anything is trusted.
 */
export const Route = createFileRoute("/api/public/stripe/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const raw = await request.text();
        const secret = process.env["STRIPE_WEBHOOK_SECRET"];
        if (!secret) return new Response("Webhook secret not configured", { status: 503 });

        const header = request.headers.get("stripe-signature") ?? "";
        const parts = Object.fromEntries(
          header.split(",").map((kv) => {
            const [k, ...rest] = kv.trim().split("=");
            return [k, rest.join("=")];
          }),
        ) as Record<string, string>;
        const timestamp = parts["t"];
        const provided = parts["v1"];
        if (!timestamp || !provided) return new Response("Invalid signature", { status: 400 });

        const enc = new TextEncoder();
        const key = await crypto.subtle.importKey(
          "raw",
          enc.encode(secret),
          { name: "HMAC", hash: "SHA-256" },
          false,
          ["sign"],
        );
        const mac = await crypto.subtle.sign("HMAC", key, enc.encode(`${timestamp}.${raw}`));
        const expected = Array.from(new Uint8Array(mac))
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");
        if (expected.length !== provided.length) return new Response("Invalid signature", { status: 401 });
        let diff = 0;
        for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
        if (diff !== 0) return new Response("Invalid signature", { status: 401 });

        // Replay guard: reject events older than 5 minutes.
        if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) {
          return new Response("Stale event", { status: 400 });
        }

        const event = JSON.parse(raw) as { type: string; data: { object: any } };
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { fulfillPaidSession, markPaymentFailed } = await import("@/lib/stripe.server");

        try {
          if (
            event.type === "checkout.session.completed" ||
            event.type === "checkout.session.async_payment_succeeded"
          ) {
            const session = event.data.object;
            if (session?.payment_status === "paid") await fulfillPaidSession(supabaseAdmin, session);
          } else if (
            event.type === "checkout.session.expired" ||
            event.type === "checkout.session.async_payment_failed"
          ) {
            await markPaymentFailed(supabaseAdmin, event.data.object?.id, event.type);
          }
        } catch (e) {
          console.error("Stripe webhook handling failed:", e);
          return new Response("Handler error", { status: 500 });
        }
        return new Response("ok");
      },
    },
  },
});