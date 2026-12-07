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
import { normalizeScore, bandForScore } from "@/lib/score";
import { useRef, useState } from "react";
import {
  Download, RefreshCw, ArrowLeft, Sparkles, Target, TrendingUp, TrendingDown,
  EyeOff, Zap, Search, Activity, MessageSquare, Crown, Brain, Heart, Flame,
  ShieldCheck, Users, Briefcase, XCircle, CheckCircle2, BookOpen, Headphones,
  Sunrise, CalendarDays, Map, MessagesSquare, AlertTriangle, Rocket, Mail, ListChecks,
} from "lucide-react";
import {
  Radar, RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, ResponsiveContainer,
} from "recharts";

const impactColor = (i?: string) =>
  i === "high" ? "bg-red-500/10 text-red-700 border-red-200"
  : i === "medium" ? "bg-amber-500/10 text-amber-700 border-amber-200"
  : "bg-emerald-500/10 text-emerald-700 border-emerald-200";

const confColor = (c?: string) =>
  c === "high" ? "bg-emerald-500/10 text-emerald-700 border-emerald-200"
  : c === "medium" ? "bg-amber-500/10 text-amber-700 border-amber-200"
  : "bg-muted text-muted-foreground";

export const Route = createFileRoute("/_authenticated/report/$questionnaireId")({
  head: () => ({ meta: [
    { title: "Aggregate Report — Insight" },
    { name: "description", content: "View behavioral scores, personalized insights, and development plans in your AI report." },
    { property: "og:title", content: "Aggregate Report — Insight" },
    { property: "og:description", content: "View behavioral scores, personalized insights, and development plans in your AI report." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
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
            Executive report · {report?.response_count ?? 0} responses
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
        <PremiumReport
          printRef={printRef}
          ai={ai}
          title={q?.title ?? "Executive Report"}
          responseCount={report?.response_count ?? 0}
          closedAt={q?.closed_at}
        />
      )}
    </div>
  );
}

// ---------- Premium executive report layout ----------

function Section({ id, icon: Icon, num, title, children }: any) {
  return (
    <section id={id} className="mt-10 break-inside-avoid">
      <div className="mb-3 flex items-center gap-3 border-b border-border pb-2">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Icon className="h-5 w-5" />
        </div>
        <div>
          <div className="text-[10px] uppercase tracking-widest text-muted-foreground">Section {num}</div>
          <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
        </div>
      </div>
      <div className="text-sm leading-relaxed">{children}</div>
    </section>
  );
}

function P({ children }: any) {
  return <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">{children}</p>;
}

function EvidenceLine({ text }: { text?: string }) {
  if (!text) return null;
  return <p className="mt-2 border-l-2 border-primary/40 pl-3 text-xs italic text-muted-foreground">Evidence: {text}</p>;
}

function PremiumReport({ printRef, ai, title, responseCount, closedAt }: any) {
  const today = new Date().toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
  const comps: any[] = (Array.isArray(ai.core_competencies) ? ai.core_competencies : []).map((c: any) => ({
    ...c,
    score: normalizeScore(c?.score),
  }));
  const radarData = comps.map((c) => ({ name: c.name, score: c.score }));

  const toc = [
    "Executive Summary","Personality Snapshot","Core Competencies","Strengths","Weaknesses",
    "Blind Spots","Biggest Bottleneck","Root Cause Analysis","Behavioral Patterns",
    "Communication Style","Leadership Style","Decision-Making Style","Emotional Intelligence",
    "Stress & Pressure Response","Trust & Reliability","Reputation Analysis",
    "Career & Professional Insights","Habits to Stop","Habits to Build",
    "Book Recommendations","Media & Learning Resources","Daily Exercises",
    "Weekly Challenges","30-Day Plan","90-Day Roadmap","Difficult Conversations",
    "Risks if Ignored","Expected Improvements","A Letter from Your Future Self","Final Action Checklist",
  ];

  return (
    <div ref={printRef} className="mx-auto max-w-[820px] bg-white text-neutral-900">
      {/* Cover */}
      <div className="relative flex min-h-[1000px] flex-col justify-between overflow-hidden bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-900 p-14 text-white">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/5 px-3 py-1 text-xs uppercase tracking-widest">
            <Sparkles className="h-3.5 w-3.5" /> Insight AI · Executive Report
          </div>
          <h1 className="mt-10 text-5xl font-semibold leading-tight tracking-tight">
            {title}
          </h1>
          {ai.cover?.subtitle && <p className="mt-3 max-w-xl text-lg text-white/70">{ai.cover.subtitle}</p>}
          {ai.cover?.tagline && (
            <p className="mt-8 max-w-lg border-l-2 border-white/40 pl-4 text-base italic text-white/80">
              “{ai.cover.tagline}”
            </p>
          )}
        </div>
        <div className="grid grid-cols-3 gap-6 border-t border-white/10 pt-6 text-xs uppercase tracking-widest text-white/60">
          <div><div className="text-white/40">Prepared</div><div className="mt-1 text-white">{today}</div></div>
          <div><div className="text-white/40">Responses</div><div className="mt-1 text-white">{responseCount}</div></div>
          <div><div className="text-white/40">Confidence</div><div className="mt-1 capitalize text-white">{ai.evidence_confidence ?? "medium"}</div></div>
        </div>
      </div>

      {/* Body */}
      <div className="px-12 py-10">
        {/* TOC */}
        <section className="mb-6 break-inside-avoid">
          <h2 className="text-xs uppercase tracking-widest text-muted-foreground">Contents</h2>
          <ol className="mt-4 grid grid-cols-2 gap-x-8 gap-y-1 text-sm">
            {toc.map((t, i) => (
              <li key={i} className="flex items-baseline gap-3 text-neutral-700">
                <span className="w-6 text-right tabular-nums text-muted-foreground">{i + 1}.</span>
                <span className="flex-1 truncate">{t}</span>
              </li>
            ))}
          </ol>
          {ai.evidence_notes && (
            <p className="mt-6 rounded-md bg-muted/50 p-3 text-xs text-muted-foreground">
              <strong className="text-foreground">Evidence note:</strong> {ai.evidence_notes}
            </p>
          )}
        </section>

        {ai.executive_summary && (
          <Section num={1} icon={Sparkles} title="Executive Summary"><P>{ai.executive_summary}</P></Section>
        )}

        {ai.personality_snapshot && (
          <Section num={2} icon={Target} title="Overall Personality Snapshot"><P>{ai.personality_snapshot}</P></Section>
        )}

        {radarData.length > 0 && (
          <Section num={3} icon={Activity} title="Core Competencies">
            <div className="grid gap-6 md:grid-cols-2">
              <div className="h-[320px]">
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart data={radarData} outerRadius="75%">
                    <PolarGrid stroke="#e5e7eb" />
                    <PolarAngleAxis dataKey="name" tick={{ fontSize: 11, fill: "#334155" }} />
                    <PolarRadiusAxis domain={[0, 100]} tick={{ fontSize: 10, fill: "#94a3b8" }} />
                    <Radar dataKey="score" stroke="#6366f1" fill="#6366f1" fillOpacity={0.35} />
                  </RadarChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-3">
                {comps.map((c, i) => (
                  <div key={i}>
                    <div className="mb-1 flex justify-between text-sm">
                      <span className="font-medium">{c.name}</span>
                      <span className="text-muted-foreground tabular-nums">{c.score}/100 · {bandForScore(c.score)}</span>
                    </div>
                    <Progress value={c.score} className="h-2" />
                    {c.interpretation && <p className="mt-1 text-xs text-muted-foreground">{c.interpretation}</p>}
                  </div>
                ))}
              </div>
            </div>
          </Section>
        )}

        {Array.isArray(ai.strengths) && ai.strengths.length > 0 && (
          <Section num={4} icon={TrendingUp} title="Strengths (ranked by impact)">
            <div className="space-y-3">
              {ai.strengths.map((s: any, i: number) => (
                <div key={i} className="rounded-lg border p-4">
                  <div className="flex items-center justify-between">
                    <div className="font-medium">{i + 1}. {s.title}</div>
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] uppercase ${impactColor(s.impact)}`}>{s.impact} impact</span>
                  </div>
                  <p className="mt-2 text-sm text-neutral-700">{s.detail}</p>
                  <EvidenceLine text={s.evidence} />
                </div>
              ))}
            </div>
          </Section>
        )}

        {Array.isArray(ai.weaknesses) && ai.weaknesses.length > 0 && (
          <Section num={5} icon={TrendingDown} title="Weaknesses (ranked by impact)">
            <div className="space-y-3">
              {ai.weaknesses.map((s: any, i: number) => (
                <div key={i} className="rounded-lg border p-4">
                  <div className="flex items-center justify-between">
                    <div className="font-medium">{i + 1}. {s.title}</div>
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] uppercase ${impactColor(s.impact)}`}>{s.impact} impact</span>
                  </div>
                  <p className="mt-2 text-sm text-neutral-700">{s.detail}</p>
                  <EvidenceLine text={s.evidence} />
                </div>
              ))}
            </div>
          </Section>
        )}

        {Array.isArray(ai.blind_spots) && ai.blind_spots.length > 0 && (
          <Section num={6} icon={EyeOff} title="Blind Spots">
            <div className="space-y-3">
              {ai.blind_spots.map((b: any, i: number) => (
                <div key={i} className="rounded-lg border border-dashed p-4">
                  <div className="font-medium">{b.title}</div>
                  <p className="mt-1 text-sm text-neutral-700">{b.detail}</p>
                  <EvidenceLine text={b.evidence} />
                </div>
              ))}
            </div>
          </Section>
        )}

        {ai.biggest_bottleneck && (
          <Section num={7} icon={Zap} title="The Single Biggest Growth Bottleneck">
            <div className="rounded-xl border-2 border-primary/40 bg-primary/5 p-5">
              <div className="text-lg font-semibold">{ai.biggest_bottleneck.title}</div>
              {ai.biggest_bottleneck.why_it_matters && <p className="mt-2 text-sm">{ai.biggest_bottleneck.why_it_matters}</p>}
              {ai.biggest_bottleneck.leverage && (
                <p className="mt-3 rounded-md bg-white/60 p-3 text-sm"><strong>Leverage:</strong> {ai.biggest_bottleneck.leverage}</p>
              )}
              <EvidenceLine text={ai.biggest_bottleneck.evidence} />
            </div>
          </Section>
        )}

        {Array.isArray(ai.root_cause_analysis) && ai.root_cause_analysis.length > 0 && (
          <Section num={8} icon={Search} title="Root Cause Analysis">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b text-left text-xs uppercase tracking-wider text-muted-foreground">
                  <th className="py-2 pr-3">Hypothesis</th>
                  <th className="py-2 pr-3">Supporting evidence</th>
                  <th className="py-2">Confidence</th>
                </tr>
              </thead>
              <tbody>
                {ai.root_cause_analysis.map((r: any, i: number) => (
                  <tr key={i} className="border-b align-top">
                    <td className="py-3 pr-3">{r.hypothesis}</td>
                    <td className="py-3 pr-3 text-neutral-700">{r.supporting_evidence}</td>
                    <td className="py-3"><span className={`rounded-full border px-2 py-0.5 text-[10px] uppercase ${confColor(r.confidence)}`}>{r.confidence}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
        )}

        {Array.isArray(ai.behavioral_patterns) && ai.behavioral_patterns.length > 0 && (
          <Section num={9} icon={Activity} title="Behavioral Patterns">
            <ul className="space-y-3">
              {ai.behavioral_patterns.map((p: any, i: number) => (
                <li key={i} className="rounded-lg bg-muted/30 p-3">
                  <div className="text-sm font-medium">{typeof p === "string" ? p : p.pattern}</div>
                  {typeof p !== "string" && p.evidence && <p className="mt-1 text-xs italic text-muted-foreground">Evidence: {p.evidence}</p>}
                </li>
              ))}
            </ul>
          </Section>
        )}

        {ai.communication_style && (
          <Section num={10} icon={MessageSquare} title="Communication Style">
            <StyleBlock data={ai.communication_style} />
          </Section>
        )}

        {ai.leadership_style && (
          <Section num={11} icon={Crown} title="Leadership Style">
            {ai.leadership_style.archetype && (
              <div className="mb-3 inline-flex rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
                Archetype: {ai.leadership_style.archetype}
              </div>
            )}
            <StyleBlock data={ai.leadership_style} strengthsKey="strengths" gapsKey="risks" gapsLabel="Risks" />
          </Section>
        )}

        {ai.decision_making_style && (
          <Section num={12} icon={Brain} title="Decision-Making Style">
            <StyleBlock data={ai.decision_making_style} strengthsKey="tendencies" strengthsLabel="Tendencies" gapsKey="risks" gapsLabel="Risks" />
          </Section>
        )}

        {ai.emotional_intelligence && (
          <Section num={13} icon={Heart} title="Emotional Intelligence">
            <div className="grid gap-3 md:grid-cols-2">
              {["self_awareness","self_regulation","motivation","empathy","social_skill"].map((k) => {
                const v = ai.emotional_intelligence?.[k];
                if (!v) return null;
                const score = normalizeScore(v.score);
                return (
                  <div key={k} className="rounded-lg border p-3">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium capitalize">{k.replace(/_/g, " ")}</span>
                      <span className="tabular-nums text-muted-foreground">{score}/100</span>
                    </div>
                    <Progress value={score} className="mt-2 h-1.5" />
                    {v.note && <p className="mt-2 text-xs text-neutral-700">{v.note}</p>}
                  </div>
                );
              })}
            </div>
            {ai.emotional_intelligence.summary && <p className="mt-4 text-sm">{ai.emotional_intelligence.summary}</p>}
          </Section>
        )}

        {ai.stress_response && (
          <Section num={14} icon={Flame} title="Stress & Pressure Response">
            <P>{ai.stress_response.summary}</P>
            <TwoColLists a={{ title: "Triggers", items: ai.stress_response.triggers }} b={{ title: "Coping patterns", items: ai.stress_response.coping_patterns }} />
            <EvidenceLine text={ai.stress_response.evidence} />
          </Section>
        )}

        {ai.trust_reliability && (
          <Section num={15} icon={ShieldCheck} title="Trust & Reliability">
            <div className="flex items-center gap-4">
              <div className="text-3xl font-semibold tabular-nums">{normalizeScore(ai.trust_reliability.score)}<span className="text-base text-muted-foreground">/100</span></div>
              <div className="flex-1"><Progress value={normalizeScore(ai.trust_reliability.score)} className="h-2" /></div>
            </div>
            <P>{ai.trust_reliability.summary}</P>
            {Array.isArray(ai.trust_reliability.signals) && (
              <ul className="mt-3 list-disc pl-5 text-sm text-neutral-700">{ai.trust_reliability.signals.map((s: string, i: number) => <li key={i}>{s}</li>)}</ul>
            )}
            <EvidenceLine text={ai.trust_reliability.evidence} />
          </Section>
        )}

        {ai.reputation_analysis && (
          <Section num={16} icon={Users} title="Reputation Analysis">
            <P>{ai.reputation_analysis.summary}</P>
            {Array.isArray(ai.reputation_analysis.likely_perceptions) && (
              <div className="mt-3 flex flex-wrap gap-2">
                {ai.reputation_analysis.likely_perceptions.map((p: string, i: number) => (
                  <span key={i} className="rounded-full bg-muted px-3 py-1 text-xs">{p}</span>
                ))}
              </div>
            )}
            {ai.reputation_analysis.gap_vs_intent && (
              <p className="mt-3 rounded-md bg-amber-50 p-3 text-sm text-amber-900"><strong>Gap vs intent:</strong> {ai.reputation_analysis.gap_vs_intent}</p>
            )}
          </Section>
        )}

        {ai.career_insights && (
          <Section num={17} icon={Briefcase} title="Career & Professional Development Insights">
            <P>{ai.career_insights.summary}</P>
            <TwoColLists
              a={{ title: "Well-suited roles", items: ai.career_insights.well_suited_roles }}
              b={{ title: "Watch-outs", items: ai.career_insights.watch_outs }}
            />
          </Section>
        )}

        {Array.isArray(ai.habits_to_stop) && ai.habits_to_stop.length > 0 && (
          <Section num={18} icon={XCircle} title="Habits That Limit Growth">
            <div className="space-y-2">
              {ai.habits_to_stop.map((h: any, i: number) => (
                <div key={i} className="rounded-lg border-l-4 border-red-400 bg-red-50/50 p-3">
                  <div className="text-sm font-medium">{h.habit}</div>
                  {h.why && <p className="mt-1 text-xs text-neutral-700">Why: {h.why}</p>}
                  <EvidenceLine text={h.evidence} />
                </div>
              ))}
            </div>
          </Section>
        )}

        {Array.isArray(ai.habits_to_build) && ai.habits_to_build.length > 0 && (
          <Section num={19} icon={CheckCircle2} title="Habits to Build">
            <div className="space-y-2">
              {ai.habits_to_build.map((h: any, i: number) => (
                <div key={i} className="rounded-lg border-l-4 border-emerald-400 bg-emerald-50/50 p-3">
                  <div className="text-sm font-medium">{h.habit}</div>
                  {h.why && <p className="mt-1 text-xs"><strong>Why:</strong> {h.why}</p>}
                  {h.how && <p className="mt-1 text-xs"><strong>How:</strong> {h.how}</p>}
                  {h.expected_gain && <p className="mt-1 text-xs text-emerald-800"><strong>Expected gain:</strong> {h.expected_gain}</p>}
                </div>
              ))}
            </div>
          </Section>
        )}

        {Array.isArray(ai.book_recommendations) && ai.book_recommendations.length > 0 && (
          <Section num={20} icon={BookOpen} title="Personalized Book Recommendations">
            <div className="grid gap-3 md:grid-cols-2">
              {ai.book_recommendations.map((b: any, i: number) => (
                <div key={i} className="rounded-lg border p-4">
                  <div className="text-sm font-semibold">{b.title}</div>
                  <div className="text-xs text-muted-foreground">by {b.author}</div>
                  {b.why_this_user && <p className="mt-2 text-xs">{b.why_this_user}</p>}
                  {b.focus_chapters && <p className="mt-2 text-xs italic text-muted-foreground">Focus: {b.focus_chapters}</p>}
                </div>
              ))}
            </div>
          </Section>
        )}

        {Array.isArray(ai.media_recommendations) && ai.media_recommendations.length > 0 && (
          <Section num={21} icon={Headphones} title="Podcasts, Channels & Learning Resources">
            <ul className="space-y-2">
              {ai.media_recommendations.map((m: any, i: number) => (
                <li key={i} className="flex gap-3 rounded-md bg-muted/30 p-3 text-sm">
                  <Badge variant="outline" className="h-fit capitalize">{m.type}</Badge>
                  <div>
                    <div className="font-medium">{m.title}</div>
                    {m.why_this_user && <div className="mt-0.5 text-xs text-neutral-700">{m.why_this_user}</div>}
                  </div>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {Array.isArray(ai.daily_exercises) && ai.daily_exercises.length > 0 && (
          <Section num={22} icon={Sunrise} title="Daily Improvement Exercises">
            <div className="space-y-2">
              {ai.daily_exercises.map((e: any, i: number) => (
                <div key={i} className="rounded-md border p-3 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="font-medium">{e.name}</span>
                    {e.duration_min && <span className="text-xs text-muted-foreground">{e.duration_min} min</span>}
                  </div>
                  {e.instructions && <p className="mt-1 text-xs text-neutral-700">{e.instructions}</p>}
                  {e.targets && <p className="mt-1 text-xs italic text-muted-foreground">Targets: {e.targets}</p>}
                </div>
              ))}
            </div>
          </Section>
        )}

        {Array.isArray(ai.weekly_challenges) && ai.weekly_challenges.length > 0 && (
          <Section num={23} icon={CalendarDays} title="Weekly Challenges">
            <div className="grid gap-3 md:grid-cols-2">
              {ai.weekly_challenges.map((w: any, i: number) => (
                <div key={i} className="rounded-lg bg-primary/5 p-3">
                  <div className="text-xs uppercase tracking-wider text-primary">Week {w.week ?? i + 1}</div>
                  <div className="mt-1 text-sm font-medium">{w.challenge}</div>
                  {w.success_metric && <div className="mt-2 text-xs text-neutral-700">✓ {w.success_metric}</div>}
                </div>
              ))}
            </div>
          </Section>
        )}

        {Array.isArray(ai.thirty_day_plan) && ai.thirty_day_plan.length > 0 && (
          <Section num={24} icon={CalendarDays} title="30-Day Development Plan">
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs md:grid-cols-3">
              {ai.thirty_day_plan.map((d: any, i: number) => (
                <div key={i} className="border-b border-dashed py-1.5">
                  <div className="font-semibold">Day {d.day ?? i + 1} <span className="ml-1 text-muted-foreground">· {d.focus}</span></div>
                  <div className="text-neutral-700">{d.task}</div>
                </div>
              ))}
            </div>
          </Section>
        )}

        {Array.isArray(ai.ninety_day_roadmap) && ai.ninety_day_roadmap.length > 0 && (
          <Section num={25} icon={Map} title="90-Day Roadmap">
            <div className="space-y-3">
              {ai.ninety_day_roadmap.map((r: any, i: number) => (
                <div key={i} className="rounded-lg border p-4">
                  <div className="flex items-center justify-between">
                    <div className="text-sm font-semibold">{r.phase}</div>
                    {r.window && <span className="text-xs text-muted-foreground">{r.window}</span>}
                  </div>
                  {r.objective && <p className="mt-1 text-sm">{r.objective}</p>}
                  {Array.isArray(r.key_actions) && (
                    <ul className="mt-2 list-disc pl-5 text-xs text-neutral-700">
                      {r.key_actions.map((a: string, j: number) => <li key={j}>{a}</li>)}
                    </ul>
                  )}
                  {r.milestone && <p className="mt-2 text-xs font-medium text-primary">Milestone: {r.milestone}</p>}
                </div>
              ))}
            </div>
          </Section>
        )}

        {Array.isArray(ai.difficult_conversations) && ai.difficult_conversations.length > 0 && (
          <Section num={26} icon={MessagesSquare} title="Example Conversations for Difficult Situations">
            <div className="space-y-3">
              {ai.difficult_conversations.map((c: any, i: number) => (
                <div key={i} className="rounded-lg border p-4">
                  <div className="text-sm font-semibold">{c.scenario}</div>
                  {c.opening_line && <p className="mt-2 rounded-md bg-muted/50 p-2 text-sm italic">“{c.opening_line}”</p>}
                  {Array.isArray(c.key_moves) && (
                    <ul className="mt-2 list-disc pl-5 text-xs text-neutral-700">
                      {c.key_moves.map((m: string, j: number) => <li key={j}>{m}</li>)}
                    </ul>
                  )}
                  {c.avoid && <p className="mt-2 text-xs text-red-700"><strong>Avoid:</strong> {c.avoid}</p>}
                </div>
              ))}
            </div>
          </Section>
        )}

        {Array.isArray(ai.risks_if_ignored) && ai.risks_if_ignored.length > 0 && (
          <Section num={27} icon={AlertTriangle} title="Risks if the Bottleneck is Not Addressed">
            <div className="space-y-2">
              {ai.risks_if_ignored.map((r: any, i: number) => (
                <div key={i} className="flex items-start gap-3 rounded-md border-l-4 border-amber-400 bg-amber-50/60 p-3">
                  <span className={`rounded-full border px-2 py-0.5 text-[10px] uppercase ${impactColor(r.likelihood === "high" ? "high" : r.likelihood === "medium" ? "medium" : "low")}`}>{r.likelihood}</span>
                  <div><div className="text-sm font-medium">{r.risk}</div><p className="text-xs text-neutral-700">{r.detail}</p></div>
                </div>
              ))}
            </div>
          </Section>
        )}

        {Array.isArray(ai.expected_improvements) && ai.expected_improvements.length > 0 && (
          <Section num={28} icon={Rocket} title="Expected Improvements if Recommendations are Followed">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b text-left text-xs uppercase tracking-wider text-muted-foreground">
                  <th className="py-2 pr-3">Area</th><th className="py-2 pr-3">Timeframe</th><th className="py-2">Outcome</th>
                </tr>
              </thead>
              <tbody>
                {ai.expected_improvements.map((e: any, i: number) => (
                  <tr key={i} className="border-b align-top">
                    <td className="py-2 pr-3 font-medium">{e.area}</td>
                    <td className="py-2 pr-3 text-muted-foreground">{e.timeframe}</td>
                    <td className="py-2 text-neutral-700">{e.outcome}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
        )}

        {ai.future_self_letter && (
          <Section num={29} icon={Mail} title="A Letter from Your Future Self">
            <div className="rounded-xl border border-primary/20 bg-gradient-to-br from-indigo-50 to-white p-6">
              <P>{ai.future_self_letter}</P>
              <div className="mt-4 text-right text-sm italic text-muted-foreground">— You, one year from now</div>
            </div>
          </Section>
        )}

        {Array.isArray(ai.final_checklist) && ai.final_checklist.length > 0 && (
          <Section num={30} icon={ListChecks} title="Final Action Checklist">
            <ul className="space-y-2">
              {ai.final_checklist.map((c: any, i: number) => (
                <li key={i} className="flex items-start gap-3 rounded-md border p-3 text-sm">
                  <span className="mt-0.5 inline-block h-4 w-4 shrink-0 rounded border border-neutral-400" />
                  <div><div className="font-medium">{c.item}</div>{c.done_when && <div className="text-xs text-muted-foreground">Done when: {c.done_when}</div>}</div>
                </li>
              ))}
            </ul>
          </Section>
        )}

        <div className="mt-14 border-t pt-6 text-center text-[11px] uppercase tracking-widest text-muted-foreground">
          Insight AI · Executive Report · Prepared {today}
        </div>
      </div>
    </div>
  );
}

function StyleBlock({ data, strengthsKey = "strengths", strengthsLabel = "Strengths", gapsKey = "gaps", gapsLabel = "Gaps" }: any) {
  return (
    <>
      {data.summary && <P>{data.summary}</P>}
      <TwoColLists
        a={{ title: strengthsLabel, items: data[strengthsKey] }}
        b={{ title: gapsLabel, items: data[gapsKey] }}
      />
      <EvidenceLine text={data.evidence} />
    </>
  );
}

function TwoColLists({ a, b }: any) {
  const hasA = Array.isArray(a?.items) && a.items.length > 0;
  const hasB = Array.isArray(b?.items) && b.items.length > 0;
  if (!hasA && !hasB) return null;
  return (
    <div className="mt-3 grid gap-4 md:grid-cols-2">
      {hasA && (
        <div>
          <div className="mb-1 text-xs uppercase tracking-wider text-muted-foreground">{a.title}</div>
          <ul className="list-disc space-y-1 pl-5 text-sm text-neutral-700">{a.items.map((x: string, i: number) => <li key={i}>{x}</li>)}</ul>
        </div>
      )}
      {hasB && (
        <div>
          <div className="mb-1 text-xs uppercase tracking-wider text-muted-foreground">{b.title}</div>
          <ul className="list-disc space-y-1 pl-5 text-sm text-neutral-700">{b.items.map((x: string, i: number) => <li key={i}>{x}</li>)}</ul>
        </div>
      )}
    </div>
  );
}
