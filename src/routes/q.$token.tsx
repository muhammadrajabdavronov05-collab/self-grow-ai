import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Slider } from "@/components/ui/slider";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

export const Route = createFileRoute("/q/$token")({
  ssr: false,
  head: () => ({ meta: [
    { title: "Anonymous Assessment — Insight" },
    { name: "description", content: "Complete an anonymous Insight behavioral assessment." },
    { property: "og:title", content: "Anonymous Assessment — Insight" },
    { property: "og:description", content: "Complete an anonymous Insight behavioral assessment." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
    { name: "robots", content: "noindex" },
  ] }),
  component: PublicQuestionnaire,
});

type Q = { id: string; prompt: string; type: string; options: any };

function storageKey(token: string) { return `insight.session.${token}`; }

function PublicQuestionnaire() {
  const { token } = Route.useParams();

  const { data, isLoading, error } = useQuery({
    queryKey: ["public-q", token],
    queryFn: async () => {
      const r = await fetch(`/api/public/q/${token}`);
      if (r.status === 404) throw new Error("This link is invalid or expired.");
      if (!r.ok) throw new Error("Failed to load questionnaire.");
      return (await r.json()) as {
        questionnaire: { id: string; title: string; description: string | null; status: string };
        questions: Q[];
      };
    },
    staleTime: 60_000,
  });

  const [session, setSession] = useState<{ responseId: string; sessionToken: string } | null>(null);
  const [answers, setAnswers] = useState<Record<string, any>>({});
  const [idx, setIdx] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  // Restore session from localStorage
  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey(token));
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.responseId && parsed?.sessionToken) {
          setSession(parsed);
          setAnswers(parsed.answers ?? {});
          setIdx(parsed.idx ?? 0);
        }
      }
    } catch {}
  }, [token]);

  // Persist session locally so refresh survives
  useEffect(() => {
    if (!session) return;
    localStorage.setItem(storageKey(token), JSON.stringify({ ...session, answers, idx }));
  }, [session, answers, idx, token]);

  async function startSession() {
    const r = await fetch(`/api/public/response/start`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token }),
    });
    if (!r.ok) {
      const t = await r.text();
      toast.error(t || "Cannot start.");
      return;
    }
    const s = await r.json();
    setSession({ responseId: s.responseId, sessionToken: s.sessionToken });
  }

  const q = data?.questionnaire;
  const questions = data?.questions ?? [];
  const total = questions.length;
  const current = questions[idx];

  // Debounced autosave per current question (fixes cursor jumping / lag on text)
  const saveTimer = useRef<any>(null);
  const latestValueRef = useRef<any>(null);
  const savingRef = useRef(false);
  const [savingUi, setSavingUi] = useState(false);

  function scheduleSave(questionId: string, value: any) {
    latestValueRef.current = { questionId, value };
    if (saveTimer.current) clearTimeout(saveTimer.current);
    setSavingUi(true);
    saveTimer.current = setTimeout(() => flushSave(), 900);
  }

  async function flushSave() {
    if (!session || !latestValueRef.current || savingRef.current) return;
    const { questionId, value } = latestValueRef.current;
    savingRef.current = true;
    try {
      await fetch(`/api/public/response/answer`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...session, questionId, value }),
      });
    } finally {
      savingRef.current = false;
      setSavingUi(false);
    }
  }

  function setAnswer(value: any) {
    if (!current) return;
    setAnswers((a) => ({ ...a, [current.id]: value }));
    scheduleSave(current.id, value);
  }

  async function goNext() {
    if (saveTimer.current) { clearTimeout(saveTimer.current); await flushSave(); }
    setIdx((i) => Math.min(total - 1, i + 1));
  }

  async function submit() {
    if (!session) return;
    if (saveTimer.current) { clearTimeout(saveTimer.current); await flushSave(); }
    const missing = questions.filter((x) => {
      const v = answers[x.id];
      if (v == null || v === "") return true;
      if (Array.isArray(v) && v.length === 0) return true;
      return false;
    });
    if (missing.length) { toast.error(`Answer all questions (${total - missing.length}/${total}).`); return; }
    setSubmitting(true);
    try {
      const r = await fetch(`/api/public/response/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(session),
      });
      if (!r.ok) throw new Error(await r.text());
      localStorage.removeItem(storageKey(token));
      setDone(true);
    } catch (e: any) {
      toast.error(e?.message ?? "Failed to submit.");
    } finally {
      setSubmitting(false);
    }
  }

  const answeredCount = useMemo(
    () => questions.filter((x) => {
      const v = answers[x.id];
      if (v == null || v === "") return false;
      if (Array.isArray(v) && v.length === 0) return false;
      return true;
    }).length,
    [questions, answers],
  );

  if (isLoading) return <CenterMsg>Loading…</CenterMsg>;
  if (error) return <CenterMsg>{(error as Error).message}</CenterMsg>;
  if (!q) return <CenterMsg>Not found.</CenterMsg>;

  if (q.status !== "open") {
    return <CenterMsg>This questionnaire is closed and no longer accepting responses.</CenterMsg>;
  }

  if (done) {
    return (
      <Shell title={q.title}>
        <Card>
          <CardHeader><CardTitle>Thank you</CardTitle></CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              Your anonymous response has been submitted. You can close this tab.
            </p>
          </CardContent>
        </Card>
      </Shell>
    );
  }

  if (!session) {
    return (
      <Shell title={q.title}>
        <Card>
          <CardHeader><CardTitle>{q.title}</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            {q.description && <p className="text-sm text-muted-foreground">{q.description}</p>}
            <div className="rounded-md bg-muted p-3 text-sm">
              This questionnaire is fully anonymous. No account is required, and your identity is
              not stored with your answers.
            </div>
            <Button onClick={startSession}>Start</Button>
          </CardContent>
        </Card>
      </Shell>
    );
  }

  if (total === 0) return <CenterMsg>No questions yet.</CenterMsg>;
  const currentValue = answers[current.id];
  const isLast = idx === total - 1;
  const canProceed =
    currentValue != null &&
    currentValue !== "" &&
    !(Array.isArray(currentValue) && currentValue.length === 0);

  return (
    <Shell title={q.title}>
      <div className="mb-6">
        <div className="flex items-center gap-3">
          <Progress value={(answeredCount / total) * 100} className="h-2" />
          <span className="whitespace-nowrap text-xs text-muted-foreground">
            {answeredCount} / {total}
          </span>
        </div>
      </div>
      <Card>
        <CardHeader>
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Question {idx + 1} of {total}
          </p>
          <CardTitle className="text-xl leading-snug">{current.prompt}</CardTitle>
        </CardHeader>
        <CardContent>
          <QuestionInput key={current.id} question={current} value={currentValue} onChange={setAnswer} />
        </CardContent>
        <div className="flex items-center justify-between border-t border-border px-6 py-3">
          <Button variant="ghost" onClick={() => setIdx(Math.max(0, idx - 1))} disabled={idx === 0}>
            Previous
          </Button>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            {savingUi && (<><Loader2 className="h-3 w-3 animate-spin" /> Saving…</>)}
          </div>
          {isLast ? (
            <Button onClick={submit} disabled={submitting || answeredCount < total}>
              {submitting ? "Submitting…" : "Submit"}
            </Button>
          ) : (
            <Button onClick={goNext} disabled={!canProceed}>Next</Button>
          )}
        </div>
      </Card>
    </Shell>
  );
}

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background px-4 py-10 text-foreground">
      <div className="mx-auto max-w-2xl">
        <div className="mb-6 flex items-center gap-2">
          <div className="h-6 w-6 rounded-md bg-primary" />
          <span className="font-semibold tracking-tight">Insight</span>
          <span className="ml-2 text-sm text-muted-foreground">· {title}</span>
        </div>
        {children}
      </div>
    </div>
  );
}
function CenterMsg({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center px-4 text-sm text-muted-foreground">
      {children}
    </div>
  );
}

// Uncontrolled text inputs (defaultValue) + onChange → schedules debounced save.
// This removes cursor-jump and lag caused by round-trip saves on every keystroke.
function QuestionInput({ question, value, onChange }: { question: Q; value: any; onChange: (v: any) => void }) {
  const opts: any = question.options ?? {};

  if (question.type === "multiple_choice") {
    const choices: string[] = opts.choices ?? [];
    return (
      <RadioGroup value={value ?? ""} onValueChange={onChange} className="space-y-2">
        {choices.map((c, i) => (
          <label key={i} className="flex cursor-pointer items-center gap-3 rounded-md border border-border p-3 hover:bg-accent">
            <RadioGroupItem value={c} id={`opt-${i}`} />
            <span className="text-sm">{c}</span>
          </label>
        ))}
      </RadioGroup>
    );
  }
  if (question.type === "scenario") {
    const choices: string[] = opts.choices ?? [];
    const multi = Boolean(opts.multi);
    if (choices.length === 0) {
      // Fallback if admin hasn't configured options yet
      return (
        <Textarea
          rows={6}
          defaultValue={value ?? ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Describe how you would respond…"
        />
      );
    }
    if (multi) {
      const selected: string[] = Array.isArray(value) ? value : [];
      const toggle = (c: string) => {
        const next = selected.includes(c) ? selected.filter((x) => x !== c) : [...selected, c];
        onChange(next);
      };
      return (
        <div className="space-y-2">
          {choices.map((c, i) => {
            const checked = selected.includes(c);
            return (
              <label key={i} className="flex cursor-pointer items-center gap-3 rounded-md border border-border p-3 hover:bg-accent">
                <input
                  type="checkbox"
                  className="h-4 w-4"
                  checked={checked}
                  onChange={() => toggle(c)}
                />
                <span className="text-sm">{c}</span>
              </label>
            );
          })}
        </div>
      );
    }
    return (
      <RadioGroup value={value ?? ""} onValueChange={onChange} className="space-y-2">
        {choices.map((c, i) => (
          <label key={i} className="flex cursor-pointer items-start gap-3 rounded-md border border-border p-3 hover:bg-accent">
            <RadioGroupItem value={c} id={`sc-${i}`} className="mt-0.5" />
            <span className="text-sm">{c}</span>
          </label>
        ))}
      </RadioGroup>
    );
  }
  if (question.type === "likert") {
    const min = Number(opts.min ?? 1);
    const max = Number(opts.max ?? 5);
    const v = typeof value === "number" ? value : min;
    return (
      <div>
        <div className="mb-2 flex justify-between text-xs text-muted-foreground">
          <span>{opts.min_label ?? "Strongly disagree"}</span>
          <span>{opts.max_label ?? "Strongly agree"}</span>
        </div>
        <Slider value={[v]} min={min} max={max} step={1} onValueChange={(vals) => onChange(vals[0])} />
        <p className="mt-3 text-center text-sm font-medium">{v}</p>
      </div>
    );
  }
  if (question.type === "yes_no") {
    return (
      <RadioGroup value={value == null ? "" : String(value)} onValueChange={(v) => onChange(v === "true")} className="flex gap-3">
        {[{ l: "Yes", v: "true" }, { l: "No", v: "false" }].map((c) => (
          <label key={c.v} className="flex flex-1 cursor-pointer items-center gap-3 rounded-md border border-border p-3 hover:bg-accent">
            <RadioGroupItem value={c.v} id={c.v} />
            <span className="text-sm">{c.l}</span>
          </label>
        ))}
      </RadioGroup>
    );
  }
  if (question.type === "short_text") {
    return (
      <Input
        defaultValue={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Type your answer…"
      />
    );
  }
  return (
    <Textarea
      rows={6}
      defaultValue={value ?? ""}
      onChange={(e) => onChange(e.target.value)}
      placeholder="Share your thoughts…"
    />
  );
}
