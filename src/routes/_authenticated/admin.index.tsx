import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { adminStats } from "@/lib/admin.functions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const Route = createFileRoute("/_authenticated/admin/")({
  component: Overview,
});

function Overview() {
  const fetchStats = useServerFn(adminStats);
  const { data } = useQuery({ queryKey: ["admin-stats"], queryFn: () => fetchStats() });
  const stats = data;
  const cards = [
    { label: "Users", value: stats?.totalUsers ?? "—" },
    { label: "Assignments", value: stats?.totalAssignments ?? "—" },
    { label: "Reports generated", value: stats?.totalReports ?? "—" },
    { label: "Waiting", value: stats?.byStatus?.waiting ?? 0 },
    { label: "In progress", value: stats?.byStatus?.in_progress ?? 0 },
    { label: "Completed", value: stats?.byStatus?.completed ?? 0 },
  ];
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {cards.map((c) => (
        <Card key={c.label}>
          <CardHeader>
            <CardTitle className="text-sm font-medium text-muted-foreground">{c.label}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-semibold">{c.value}</p>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}