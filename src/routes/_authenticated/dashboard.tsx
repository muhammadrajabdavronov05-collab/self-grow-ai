import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({ meta: [{ title: "Dashboard — Insight" }] }),
  component: Dashboard,
});

function Dashboard() {
  const { user } = Route.useRouteContext();
  const navigate = useNavigate();

  const { data: isAdmin, isLoading } = useQuery({
    queryKey: ["is-admin", user.id],
    queryFn: async () => {
      const { data } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", user.id)
        .eq("role", "admin")
        .maybeSingle();
      return !!data;
    },
    staleTime: 60_000,
  });

  useEffect(() => {
    if (isAdmin) navigate({ to: "/admin", replace: true });
  }, [isAdmin, navigate]);

  if (isLoading || isAdmin) {
    return <p className="text-sm text-muted-foreground">Loading…</p>;
  }

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Welcome</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          This account is a standard user. Participants no longer need an account — anyone with a
          questionnaire link can answer anonymously.
        </p>
      </div>
      <Card>
        <CardContent className="flex flex-col items-center py-16 text-center">
          <div className="mb-4 h-12 w-12 rounded-full bg-muted" />
          <h3 className="font-medium">Nothing here for a standard user</h3>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            If you were expecting the admin dashboard, ask your workspace owner to grant you the
            administrator code, or sign out and create a new admin account.
          </p>
          <div className="mt-4">
            <Link to="/"><Button variant="outline">Back home</Button></Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
