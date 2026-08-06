import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const Body = z.object({ token: z.string().min(4).max(64) });

export const Route = createFileRoute("/api/public/response/start")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { startResponse, flowErrorResponse } = await import("@/lib/response-flow.server");
        let payload: unknown;
        try { payload = await request.json(); } catch { return Response.json({ error: "Bad JSON" }, { status: 400 }); }
        const parsed = Body.safeParse(payload);
        if (!parsed.success) return Response.json({ error: "Invalid input" }, { status: 400 });
        try {
          return Response.json(await startResponse(parsed.data.token));
        } catch (e) {
          return flowErrorResponse(e);
        }
      },
    },
  },
});
