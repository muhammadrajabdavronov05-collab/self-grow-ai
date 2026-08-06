import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const Body = z.object({
  responseId: z.string().uuid(),
  sessionToken: z.string().min(16).max(128),
  questionId: z.string().uuid(),
  value: z.any(),
});

export const Route = createFileRoute("/api/public/response/answer")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { saveAnswer, flowErrorResponse } = await import("@/lib/response-flow.server");
        let payload: unknown;
        try { payload = await request.json(); } catch { return Response.json({ error: "Bad JSON" }, { status: 400 }); }
        const parsed = Body.safeParse(payload);
        if (!parsed.success) return Response.json({ error: "Invalid input" }, { status: 400 });
        try {
          return Response.json(await saveAnswer(parsed.data));
        } catch (e) {
          return flowErrorResponse(e);
        }
      },
    },
  },
});
