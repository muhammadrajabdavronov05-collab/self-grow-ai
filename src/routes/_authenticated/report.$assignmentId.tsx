import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { Loader2, Download } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export const Route = createFileRoute("/_authenticated/report/$assignmentId")({
  head: () => ({ meta: [{ title: "Your Report — Insight" }] }),
  component: ReportPage,
});

function ReportPage() {
  const { assignmentId } = Route.useParams();
  const reportRef = useRef<HTMLDivElement>(null);
  const [pdfBusy, setPdfBusy] = useState(false);

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["report", assignmentId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("reports")
        .select("ai_json, summary, model, created_at, assignments(questionnaire_id, assigned_user_id, questionnaires(title))")
        .eq("assignment_id", assignmentId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    refetchInterval: (q) => (q.state.data ? false : 3000),
  });

  useEffect(() => {
    // Poll for a bit if not yet ready
    if (!data) refetch();
  }, [assignmentId]);

  async function downloadPdf() {
    if (!reportRef.current) return;
    setPdfBusy(true);
    try {
      const [{ default: html2canvas }, { default: jsPDF }] = await Promise.all([
        import("html2canvas"),
        import("jspdf"),
      ]);
      const canvas = await html2canvas(reportRef.current, { scale: 2, backgroundColor: "#ffffff" });
      const imgData = canvas.toDataURL("image/png");
      const pdf = new jsPDF({ unit: "pt", format: "a4" });
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const imgWidth = pageWidth;
      const imgHeight = (canvas.height * imgWidth) / canvas.width;
      let heightLeft = imgHeight;
      let position = 0;
      pdf.addImage(imgData, "PNG", 0, position, imgWidth, imgHeight);
      heightLeft -= pageHeight;
      while (heightLeft > 0) {
        position -= pageHeight;
        pdf.addPage();
        pdf.addImage(imgData, "PNG", 0, position, imgWidth, imgHeight);
        heightLeft -= pageHeight;
      }
      pdf.save(`insight-report-${assignmentId.slice(0, 8)}.pdf`);
    } finally {
      setPdfBusy(false);
    }
  }

  if (isLoading) return <p className="text-sm text-muted-foreground">Loading report…</p>;

  if (!data) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center py-16 text-center">
          <Loader2 className="mb-4 h-8 w-8 animate-spin text-primary" />
          <h3 className="font-medium">Generating your report</h3>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            Our AI is analyzing your answers. This typically takes 20–60 seconds.
          </p>
        </CardContent>
      </Card>
    );
  }

  const r: any = data.ai_json ?? {};
  const title = (data as any).assignments?.questionnaires?.title ?? "Behavioral Assessment";

  return (
    <div>
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <p className="text-sm text-muted-foreground">Report</p>
          <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        </div>
        <Button onClick={downloadPdf} disabled={pdfBusy}>
          {pdfBusy ? (
            <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Preparing…</>
          ) : (
            <><Download className="mr-2 h-4 w-4" /> Download PDF</>
          )}
        </Button>
      </div>

      <div ref={reportRef} className="space-y-6 bg-background p-2">
        <Section title="Executive summary">
          <p className="leading-relaxed text-foreground">{r.executive_summary}</p>
        </Section>

        <Section title="Personality scores">
          <div className="grid gap-3 md:grid-cols-2">
            {(r.personality_scores ?? []).map((s: any, i: number) => (
              <div key={i} className="rounded-lg border border-border p-4">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-sm font-medium">{s.name}</span>
                  <span className="text-sm text-muted-foreground">{s.score}/100</span>
                </div>
                <Progress value={s.score} className="h-2" />
                {s.note && <p className="mt-2 text-xs text-muted-foreground">{s.note}</p>}
              </div>
            ))}
          </div>
        </Section>

        <div className="grid gap-6 md:grid-cols-2">
          <Section title="Top strengths">
            <ul className="space-y-3">
              {(r.top_strengths ?? []).map((s: any, i: number) => (
                <li key={i}>
                  <p className="font-medium">{s.title}</p>
                  <p className="text-sm text-muted-foreground">{s.detail}</p>
                </li>
              ))}
            </ul>
          </Section>
          <Section title="Main weaknesses">
            <ul className="space-y-3">
              {(r.main_weaknesses ?? []).map((s: any, i: number) => (
                <li key={i}>
                  <p className="font-medium">{s.title}</p>
                  <p className="text-sm text-muted-foreground">{s.impact}</p>
                </li>
              ))}
            </ul>
          </Section>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <Section title="Hidden patterns">
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {(r.hidden_patterns ?? []).map((p: string, i: number) => <li key={i}>{p}</li>)}
            </ul>
          </Section>
          <Section title="Blind spots">
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {(r.blind_spots ?? []).map((p: string, i: number) => <li key={i}>{p}</li>)}
            </ul>
          </Section>
        </div>

        {r.public_behavior && (
          <Section title="How you show up in public">
            <p className="leading-relaxed">{r.public_behavior}</p>
          </Section>
        )}

        {r.professional_analysis && (
          <Section title="Professional analysis">
            <div className="grid gap-4 md:grid-cols-2 text-sm">
              <KV label="Suitable careers" value={(r.professional_analysis.suitable_careers ?? []).join(", ")} />
              <KV label="Leadership potential" value={r.professional_analysis.leadership_potential} />
              <KV label="Ideal work environment" value={r.professional_analysis.work_environment} />
              <KV label="Learning style" value={r.professional_analysis.learning_style} />
            </div>
          </Section>
        )}

        {r.emotional_analysis && (
          <Section title="Emotional analysis">
            <div className="grid gap-4 md:grid-cols-3 text-sm">
              <KV label="Stress response" value={r.emotional_analysis.stress_response} />
              <KV label="Emotional regulation" value={r.emotional_analysis.emotional_regulation} />
              <KV label="Reaction to criticism" value={r.emotional_analysis.reaction_to_criticism} />
            </div>
          </Section>
        )}

        {r.improvement_plan && (
          <Section title="Personalized improvement plan">
            <div className="grid gap-4 md:grid-cols-3 text-sm">
              <ListBlock title="Daily habits" items={r.improvement_plan.daily_habits} />
              <ListBlock title="Weekly habits" items={r.improvement_plan.weekly_habits} />
              <ListBlock title="Monthly habits" items={r.improvement_plan.monthly_habits} />
            </div>
            <div className="mt-4 grid gap-4 md:grid-cols-2 text-sm">
              <ListBlock title="Exercises" items={r.improvement_plan.exercises} />
              <div>
                <p className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">Recommended resources</p>
                <ul className="space-y-1">
                  {(r.improvement_plan.resources ?? []).map((x: any, i: number) => (
                    <li key={i}>· <span className="font-medium">{x.title}</span> <span className="text-muted-foreground">({x.type})</span></li>
                  ))}
                </ul>
              </div>
            </div>
          </Section>
        )}

        {r.thirty_day_challenge && (
          <Section title="30-day challenge">
            <ol className="grid gap-2 md:grid-cols-2">
              {(r.thirty_day_challenge ?? []).map((c: any, i: number) => (
                <li key={i} className="rounded-md border border-border p-3 text-sm">
                  <span className="mr-2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs font-medium text-primary-foreground">
                    {c.day}
                  </span>
                  {c.task}
                </li>
              ))}
            </ol>
          </Section>
        )}

        {r.final_conclusion && (
          <Section title="Final conclusion">
            <p className="leading-relaxed">{r.final_conclusion}</p>
          </Section>
        )}
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{title}</CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function KV({ label, value }: { label: string; value?: string }) {
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-1">{value ?? "—"}</p>
    </div>
  );
}

function ListBlock({ title, items }: { title: string; items?: string[] }) {
  return (
    <div>
      <p className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">{title}</p>
      <ul className="list-disc space-y-1 pl-5">
        {(items ?? []).map((x, i) => <li key={i}>{x}</li>)}
      </ul>
    </div>
  );
}