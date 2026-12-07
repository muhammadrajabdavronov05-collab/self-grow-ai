import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { adminStats } from "@/lib/admin.functions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const Route = createFileRoute("/_authenticated/admin/")({
  head: () => ({ meta: [
    { title: "Admin Overview — Insight" },
    { name: "description", content: "Track questionnaires, completed anonymous responses, and AI reports." },
    { property: "og:title", content: "Admin Overview — Insight" },
    { property: "og:description", content: "Track questionnaires, completed anonymous responses, and AI reports." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: Overview,
});

function Overview() {
  const fetchStats = useServerFn(adminStats);
  const { data } = useQuery({
    queryKey: ["admin-stats"],
    queryFn: () => fetchStats(),
    refetchInterval: 15000,
  });
  const s = data;
  const cards = [
    { label: "Questionnaires", value: s?.totalQuestionnaires ?? "—" },
    { label: "Open", value: s?.questionnairesByStatus?.open ?? 0 },
    { label: "Closed", value: s?.questionnairesByStatus?.closed ?? 0 },
    { label: "Total responses", value: s?.totalResponses ?? 0 },
    { label: "Completed responses", value: s?.respByStatus?.completed ?? 0 },
    { label: "AI reports", value: s?.totalReports ?? 0 },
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
