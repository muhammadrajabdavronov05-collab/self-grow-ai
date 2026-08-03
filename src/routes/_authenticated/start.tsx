import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { Copy, Users, ListChecks, Rocket } from "lucide-react";
import { listAvailablePublicTemplates, startSelfServiceQuestionnaire } from "@/lib/admin.functions";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/_authenticated/start")({
  head: () => ({
    meta: [
      { title: "Start a new questionnaire — Insight" },
      { name: "description", content: "Browse ready-made assessment templates and launch your own anonymous questionnaire in one click — no admin approval needed." },
      { property: "og:title", content: "Start a new questionnaire — Insight" },
      { property: "og:description", content: "Launch your own anonymous behavioral assessment in one click." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: StartPage,
});

function StartPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const fetchTemplates = useServerFn(listAvailablePublicTemplates);
  const start = useServerFn(startSelfServiceQuestionnaire);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [created, setCreated] = useState<{ title: string; url: string } | null>(null);

  const { data } = useQuery({
    queryKey: ["available-public-templates"],
    queryFn: () => fetchTemplates(),
  });
  const items = data?.publicTemplates ?? [];

  const publicBase =
    (import.meta.env.VITE_PUBLIC_APP_URL as string | undefined)?.replace(/\/$/, "") ||
    (typeof window !== "undefined" ? window.location.origin : "");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Start a new questionnaire</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Choose a template, launch it instantly, and share your anonymous link. Responses stay fully anonymous.
        </p>
      </div>

      {created && (
        <Card className="border-primary/40 bg-primary/5">
          <CardContent className="space-y-3 py-4">
            <p className="font-medium">“{created.title}” is live</p>
            <p className="text-sm text-muted-foreground">
              Share this link with your respondents. It's also saved on your dashboard.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="max-w-md truncate rounded bg-muted px-2 py-1 text-xs">{created.url}</code>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  navigator.clipboard.writeText(created.url);
                  toast.success("Share link copied");
                }}
              >
                <Copy className="mr-2 h-4 w-4" /> Copy link
              </Button>
              <Button size="sm" onClick={() => navigate({ to: "/dashboard" })}>
                Go to dashboard
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        {items.map((t: any) => (
          <Card key={t.id} className="flex flex-col">
            <CardContent className="flex flex-1 flex-col gap-3 py-4">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-medium">{t.title}</p>
                <Badge variant="secondary">
                  <ListChecks className="mr-1 h-3 w-3" /> {t.question_count} questions
                </Badge>
              </div>
              {t.description && (
                <p className="text-sm text-muted-foreground">{t.description}</p>
              )}
              <p className="flex items-center gap-1 text-xs text-muted-foreground">
                <Users className="h-3 w-3" /> Recommended respondents: {t.recommended_respondents}
              </p>
              {(t.min_required_responses ?? 0) > 0 && (
                <p className="text-xs text-muted-foreground">
                  AI report unlocks after {t.min_required_responses} completed responses.
                </p>
              )}
              <div className="mt-auto pt-2">
                <Button
                  disabled={busyId === t.id}
                  onClick={async () => {
                    setBusyId(t.id);
                    try {
                      const res = await start({ data: { publicTemplateId: t.id } });
                      const url = `${publicBase}/q/${res.questionnaire.share_token}`;
                      setCreated({ title: res.questionnaire.title, url });
                      qc.invalidateQueries({ queryKey: ["my-questionnaires"] });
                      toast.success("Questionnaire created — link ready to share");
                    } catch (e: any) {
                      toast.error(e?.message ?? "Failed to start");
                    } finally {
                      setBusyId(null);
                    }
                  }}
                >
                  <Rocket className="mr-2 h-4 w-4" />
                  {busyId === t.id ? "Creating…" : "Start questionnaire"}
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
        {items.length === 0 && (
          <Card className="md:col-span-2">
            <CardContent className="py-16 text-center text-sm text-muted-foreground">
              No templates are published yet. Check back soon.
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
