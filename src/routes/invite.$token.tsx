import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { acceptInvite } from "@/lib/assessment.functions";
import { useServerFn } from "@tanstack/react-start";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2 } from "lucide-react";

export const Route = createFileRoute("/invite/$token")({
  head: () => ({ meta: [{ title: "Assessment invitation — Insight" }] }),
  component: InvitePage,
});

function InvitePage() {
  const { token } = Route.useParams();
  const navigate = useNavigate();
  const accept = useServerFn(acceptInvite);
  const [status, setStatus] = useState("Verifying invitation…");

  useEffect(() => {
    (async () => {
      const { data } = await supabase.auth.getSession();
      if (!data.session) {
        sessionStorage.setItem("pendingInvite", token);
        navigate({ to: "/auth" });
        return;
      }
      try {
        const res = await accept({ data: { token } });
        navigate({
          to: res.status === "completed" ? "/report/$assignmentId" : "/assessment/$assignmentId",
          params: { assignmentId: res.assignmentId },
        });
      } catch (e: any) {
        setStatus(e?.message ?? "This invitation is not valid.");
      }
    })();
  }, [token, navigate, accept]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Invitation</CardTitle>
        </CardHeader>
        <CardContent className="flex items-center gap-3 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>{status}</span>
        </CardContent>
      </Card>
    </div>
  );
}