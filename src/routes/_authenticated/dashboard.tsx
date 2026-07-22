import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { getMyRole } from "@/lib/admin.functions";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({ meta: [{ title: "Dashboard — Insight" }] }),
  component: Dashboard,
});

function Dashboard() {
  const { user } = Route.useRouteContext();
  const getRole = useServerFn(getMyRole);

  const { data: roleData } = useQuery({
    queryKey: ["my-role", user.id],
    queryFn: () => getRole(),
    staleTime: 60_000,
  });
  const isAdmin = roleData?.role === "admin";

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Welcome</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {isAdmin
            ? "You have full administrator access plus every standard user feature. Jump into the admin console to build questionnaires or stay here for a quick overview."
            : "Participants no longer need an account — anyone with a questionnaire link can answer anonymously."}
        </p>
      </div>
      <Card>
        <CardContent className="flex flex-col items-center py-16 text-center">
          <div className="mb-4 h-12 w-12 rounded-full bg-muted" />
          <h3 className="font-medium">
            {isAdmin ? "Everything is at your fingertips" : "Welcome to Insight"}
          </h3>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            {isAdmin
              ? "Manage questionnaires, invite participants, close collections, and download AI reports from the admin console."
              : "There's nothing to do here yet. If you were invited to a questionnaire, open the link that was shared with you."}
          </p>
          <div className="mt-4 flex gap-2">
            {isAdmin && (
              <Link to="/admin">
                <Button>Open admin console</Button>
              </Link>
            )}
            <Link to="/">
              <Button variant="outline">Back home</Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
