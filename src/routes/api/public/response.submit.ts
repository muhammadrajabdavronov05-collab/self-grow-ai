import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const Body = z.object({
  responseId: z.string().uuid(),
  sessionToken: z.string().min(16).max(128),
});

export const Route = createFileRoute("/api/public/response/submit")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let payload: unknown;
        try { payload = await request.json(); } catch { return new Response("Bad JSON", { status: 400 }); }
        const parsed = Body.safeParse(payload);
        if (!parsed.success) return new Response("Invalid input", { status: 400 });
        const { responseId, sessionToken } = parsed.data;

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: resp } = await supabaseAdmin
          .from("responses")
          .select("id, status, questionnaire_id, questionnaires!inner(status)")
          .eq("id", responseId)
          .eq("session_token", sessionToken)
          .maybeSingle();
        if (!resp) return new Response("Not found", { status: 404 });
        if (resp.status === "completed") return Response.json({ ok: true, already: true });
        if ((resp as any).questionnaires?.status !== "open") {
          return Response.json({ error: "Questionnaire is closed." }, { status: 403 });
        }

        const { error } = await supabaseAdmin
          .from("responses")
          .update({ status: "completed", completed_at: new Date().toISOString() })
          .eq("id", responseId);
        if (error) return new Response(error.message, { status: 500 });
        return Response.json({ ok: true });
      },
    },
  },
});
