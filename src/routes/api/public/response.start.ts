import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const Body = z.object({ token: z.string().min(4).max(64) });

function randomToken(len = 32) {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export const Route = createFileRoute("/api/public/response/start")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let payload: unknown;
        try { payload = await request.json(); } catch { return new Response("Bad JSON", { status: 400 }); }
        const parsed = Body.safeParse(payload);
        if (!parsed.success) return new Response("Invalid input", { status: 400 });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: q } = await supabaseAdmin
          .from("questionnaires")
          .select("id, status, created_by")
          .eq("share_token", parsed.data.token)
          .maybeSingle();
        if (!q || !q.created_by) return new Response("Not found", { status: 404 });
        if (q.status !== "open") {
          return Response.json({ error: "This questionnaire is closed." }, { status: 403 });
        }

        const sessionToken = randomToken(32);
        const { data: resp, error } = await supabaseAdmin
          .from("responses")
          .insert({
            questionnaire_id: q.id,
            creator_id: q.created_by,
            session_token: sessionToken,
            meta: {
              ua: request.headers.get("user-agent") ?? "",
            },
          })
          .select("id, session_token")
          .single();
        if (error) return new Response(error.message, { status: 500 });

        return Response.json({ responseId: resp.id, sessionToken: resp.session_token });
      },
    },
  },
});
