import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { regenerateAggregateReport } from "@/lib/assessment.functions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { useRef, useState } from "react";
import { Download, RefreshCw, ArrowLeft } from "lucide-react";

export const Route = createFileRoute("/_authenticated/report/$questionnaireId")({
  head: () => ({ meta: [{ title: "Aggregate report — Insight" }] }),
  component: ReportPage,
});

function ReportPage() {
  const { questionnaireId } = Route.useParams();
  const regen = useServerFn(regenerateAggregateReport);
  const [regenerating, setRegenerating] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const printRef = useRef<HTMLDivElement>(null);

  const { data, refetch, isLoading } = useQuery({
    queryKey: ["aggregate-report", questionnaireId],
    queryFn: async () => {
      const { data: q } = await supabase
        .from("questionnaires")
        .select("id, title, description, status, closed_at")
        .eq("id", questionnaireId)
        .maybeSingle();
      const { data: report } = await supabase
        .from("aggregate_reports")
        .select("*")
        .eq("questionnaire_id", questionnaireId)
        .maybeSingle();
      return { q, report };
    },
  });

  async function downloadPdf() {
    const el = printRef.current;
    if (!el || downloading) return;
    setDownloading(true);
    const t = toast.loading("Generating PDF…");
    try {
      // html2canvas-pro supports modern CSS color functions (oklch/lch)
      // used by Tailwind v4 tokens — the legacy html2canvas throws on them.
      const [{ default: html2canvas }, jsPDFMod] = await Promise.all([
        import("html2canvas-pro"),
        import("jspdf"),
      ]);
      const jsPDF = (jsPDFMod as any).default ?? (jsPDFMod as any).jsPDF;
      const canvas = await html2canvas(el, {
        scale: 2,
        backgroundColor: "#ffffff",
        useCORS: true,
        logging: false,
      });
      const img = canvas.toDataURL("image/png");
      const pdf = new jsPDF("p", "mm", "a4");
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const imgWidth = pageWidth;
      const imgHeight = (canvas.height * imgWidth) / canvas.width;
      let heightLeft = imgHeight;
      let position = 0;
      pdf.addImage(img, "PNG", 0, position, imgWidth, imgHeight);
      heightLeft -= pageHeight;
      while (heightLeft > 0) {
        position -= pageHeight;
        pdf.addPage();
        pdf.addImage(img, "PNG", 0, position, imgWidth, imgHeight);
        heightLeft -= pageHeight;
      }
      const today = new Date().toISOString().slice(0, 10);
      const safeTitle = (data?.q?.title ?? "report")
        .replace(/[^a-z0-9-_ ]/gi, "_")
        .trim()
        .replace(/\s+/g, "_");
      const filename = `InsightAI_Report_${safeTitle}_${today}.pdf`;
      const blob = pdf.output("blob");
      const url = URL.createObjectURL(blob);
      const ua = navigator.userAgent || "";
      const isIOS = /iPad|iPhone|iPod/.test(ua) && !(window as any).MSStream;
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.rel = "noopener";
      // iOS Safari ignores the download attribute; open in a new tab so the
      // user can use the system share sheet to save the file.
      if (isIOS) a.target = "_blank";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      toast.success(isIOS ? "PDF opened — use Share to save." : "PDF downloaded.", { id: t });
    } catch (e: any) {
      console.error("PDF export failed", e);
      toast.error(e?.message ?? "Failed to generate PDF. Please try again.", { id: t });
    } finally {
      setDownloading(false);
    }
  }

  async function handleRegen() {
    setRegenerating(true);
    const t = toast.loading("Regenerating report…");
    try {
      await regen({ data: { questionnaireId } });
      toast.success("Report updated.", { id: t });
      refetch();
    } catch (e: any) {
      toast.error(e?.message ?? "Failed", { id: t });
    } finally {
      setRegenerating(false);
    }
  }

  if (isLoading) return <p className="text-sm text-muted-foreground">Loading report…</p>;

  const q = data?.q;
  const report: any = data?.report;
  const ai = report?.ai_json ?? null;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <Link to="/admin/questionnaires" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="mr-1 h-4 w-4" /> Questionnaires
          </Link>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">{q?.title}</h1>
          <p className="text-sm text-muted-foreground">
            Aggregate AI analysis · {report?.response_count ?? 0} responses
            {q?.closed_at ? ` · closed ${new Date(q.closed_at).toLocaleString()}` : ""}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={handleRegen} disabled={regenerating}>
            <RefreshCw className="mr-2 h-4 w-4" /> {regenerating ? "Regenerating…" : "Regenerate"}
          </Button>
          <Button onClick={downloadPdf} disabled={!ai || downloading}>
            <Download className="mr-2 h-4 w-4" /> {downloading ? "Generating…" : "Download PDF"}
          </Button>
        </div>
      </div>

      {!ai ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No AI report yet. Close the questionnaire from the Questionnaires tab to generate one.
          </CardContent>
        </Card>
      ) : (
        <div ref={printRef} className="space-y-4 bg-background p-6">
          {ai.executive_summary && (
            <Card>
              <CardHeader><CardTitle>Executive summary</CardTitle></CardHeader>
              <CardContent><p className="whitespace-pre-wrap text-sm leading-relaxed">{ai.executive_summary}</p></CardContent>
            </Card>
          )}

          {Array.isArray(ai.scores) && ai.scores.length > 0 && (
            <Card>
              <CardHeader><CardTitle>Group scores</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                {ai.scores.map((s: any, i: number) => (
                  <div key={i}>
                    <div className="mb-1 flex justify-between text-sm">
                      <span className="font-medium">{s.dimension}</span>
                      <span className="text-muted-foreground">{s.score}/100</span>
                    </div>
                    <Progress value={Number(s.score) || 0} className="h-2" />
                    {s.interpretation && <p className="mt-1 text-xs text-muted-foreground">{s.interpretation}</p>}
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            {Array.isArray(ai.strengths) && (
              <Card>
                <CardHeader><CardTitle>Strengths</CardTitle></CardHeader>
                <CardContent><ul className="space-y-2 text-sm">{ai.strengths.map((s: string, i: number) => (<li key={i}>• {s}</li>))}</ul></CardContent>
              </Card>
            )}
            {Array.isArray(ai.weaknesses ?? ai.risks) && (
              <Card>
                <CardHeader><CardTitle>Risks & growth areas</CardTitle></CardHeader>
                <CardContent><ul className="space-y-2 text-sm">{(ai.weaknesses ?? ai.risks).map((s: string, i: number) => (<li key={i}>• {s}</li>))}</ul></CardContent>
              </Card>
            )}
          </div>

          {Array.isArray(ai.patterns) && ai.patterns.length > 0 && (
            <Card>
              <CardHeader><CardTitle>Emerging patterns</CardTitle></CardHeader>
              <CardContent>
                <ul className="space-y-2 text-sm">
                  {ai.patterns.map((p: any, i: number) => (
                    <li key={i}>
                      {typeof p === "string" ? p : (<><Badge variant="secondary" className="mr-2">{p.label}</Badge>{p.detail}</>)}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}

          {ai.emotional_intelligence && (
            <Card>
              <CardHeader><CardTitle>Emotional intelligence</CardTitle></CardHeader>
              <CardContent><p className="whitespace-pre-wrap text-sm leading-relaxed">{typeof ai.emotional_intelligence === "string" ? ai.emotional_intelligence : JSON.stringify(ai.emotional_intelligence, null, 2)}</p></CardContent>
            </Card>
          )}

          {Array.isArray(ai.recommendations) && ai.recommendations.length > 0 && (
            <Card>
              <CardHeader><CardTitle>Recommendations</CardTitle></CardHeader>
              <CardContent><ul className="space-y-2 text-sm">{ai.recommendations.map((r: string, i: number) => (<li key={i}>{i + 1}. {r}</li>))}</ul></CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
