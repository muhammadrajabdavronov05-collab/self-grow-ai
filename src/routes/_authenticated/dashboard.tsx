import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({ meta: [{ title: "Dashboard — Insight" }] }),
  component: Dashboard,
});

const STATUS_COLOR: Record<string, string> = {
  waiting: "bg-muted text-muted-foreground",
  in_progress: "bg-primary/10 text-primary",
  completed: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  expired: "bg-destructive/10 text-destructive",
};

function Dashboard() {
  const { data, isLoading } = useQuery({
    queryKey: ["my-assignments"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("assignments")
        .select("id, status, created_at, completed_at, questionnaire_id, questionnaires(title, description)")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-2xl font-semibold tracking-tight">My assessments</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Assessments assigned to you appear here. Have an invitation? Paste the link into your browser to accept it.
        </p>
      </div>

      {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}

      {!isLoading && (data?.length ?? 0) === 0 && (
        <Card>
          <CardContent className="flex flex-col items-center py-16 text-center">
            <div className="mb-4 h-12 w-12 rounded-full bg-muted" />
            <h3 className="font-medium">No assessments yet</h3>
            <p className="mt-1 max-w-sm text-sm text-muted-foreground">
              An administrator will send you a unique invitation link when an assessment is ready for you.
            </p>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-3">
        {(data ?? []).map((a: any) => (
          <Card key={a.id}>
            <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
              <div>
                <CardTitle className="text-base">{a.questionnaires?.title ?? "Assessment"}</CardTitle>
                {a.questionnaires?.description && (
                  <p className="mt-1 text-sm text-muted-foreground">{a.questionnaires.description}</p>
                )}
              </div>
              <Badge className={STATUS_COLOR[a.status] ?? ""} variant="secondary">
                {a.status.replace("_", " ")}
              </Badge>
            </CardHeader>
            <CardContent className="flex justify-end gap-2">
              {a.status === "completed" ? (
                <Link to="/report/$assignmentId" params={{ assignmentId: a.id }}>
                  <Button>View report</Button>
                </Link>
              ) : (
                <Link to="/assessment/$assignmentId" params={{ assignmentId: a.id }}>
                  <Button>{a.status === "waiting" ? "Start" : "Continue"}</Button>
                </Link>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}