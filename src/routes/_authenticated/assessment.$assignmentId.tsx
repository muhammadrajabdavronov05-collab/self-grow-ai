import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Checkbox } from "@/components/ui/checkbox";
import { useServerFn } from "@tanstack/react-start";
import { finishAssessment } from "@/lib/assessment.functions";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

export const Route = createFileRoute("/_authenticated/assessment/$assignmentId")({
  head: () => ({ meta: [{ title: "Assessment — Insight" }] }),
  component: AssessmentPage,
});

function AssessmentPage() {
  const { assignmentId } = Route.useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const finish = useServerFn(finishAssessment);
  const [idx, setIdx] = useState(0);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["assessment", assignmentId],
    queryFn: async () => {
      const { data: assign, error: aErr } = await supabase
        .from("assignments")
        .select("id, status, questionnaire_id, questionnaires(title, description)")
        .eq("id", assignmentId)
        .single();
      if (aErr) throw aErr;

      const { data: qq, error: qErr } = await supabase
        .from("questionnaire_questions")
        .select("sort_order, questions(id, prompt, type, options, question_categories(name))")
        .eq("questionnaire_id", assign.questionnaire_id)
        .order("sort_order");
      if (qErr) throw qErr;
      const questions = (qq ?? []).map((r: any) => r.questions).filter(Boolean);

      const { data: answers } = await supabase
        .from("answers")
        .select("question_id, value")
        .eq("assignment_id", assignmentId);
      const map: Record<string, any> = {};
      (answers ?? []).forEach((a) => (map[a.question_id] = a.value));

      return { assign, questions, answers: map };
    },
  });

  useEffect(() => {
    // Mark started on first load
    if (data?.assign && data.assign.status === "waiting") {
      supabase
        .from("assignments")
        .update({ status: "in_progress", started_at: new Date().toISOString() })
        .eq("id", assignmentId)
        .then(() => qc.invalidateQueries({ queryKey: ["my-assignments"] }));
    }
  }, [data?.assign, assignmentId, qc]);

  // Start at first unanswered question
  useEffect(() => {
    if (!data) return;
    const firstUnansweredIdx = data.questions.findIndex((q: any) => data.answers[q.id] == null);
    setIdx(firstUnansweredIdx === -1 ? data.questions.length - 1 : firstUnansweredIdx);
  }, [data?.questions.length]);

  const questions = data?.questions ?? [];
  const total = questions.length;
  const current: any = questions[idx];
  const currentValue = current ? data?.answers[current.id] : undefined;

  async function saveAnswer(value: any) {
    if (!current) return;
    setSaving(true);
    try {
      const { error } = await supabase.from("answers").upsert(
        { assignment_id: assignmentId, question_id: current.id, value, updated_at: new Date().toISOString() },
        { onConflict: "assignment_id,question_id" },
      );
      if (error) throw error;
      // Optimistically update
      qc.setQueryData(["assessment", assignmentId], (prev: any) =>
        prev ? { ...prev, answers: { ...prev.answers, [current.id]: value } } : prev,
      );
    } catch (e: any) {
      toast.error(e?.message ?? "Failed to save answer");
    } finally {
      setSaving(false);
    }
  }

  const answeredCount = useMemo(
    () => questions.filter((q: any) => data?.answers[q.id] != null).length,
    [questions, data?.answers],
  );

  if (isLoading || !data) return <p className="text-sm text-muted-foreground">Loading assessment…</p>;

  if (data.assign.status === "completed") {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Assessment completed</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">This assessment is locked. Your report is ready.</p>
        </CardContent>
        <CardFooter>
          <Link to="/report/$assignmentId" params={{ assignmentId }}>
            <Button>View your report</Button>
          </Link>
        </CardFooter>
      </Card>
    );
  }

  if (total === 0) {
    return <p className="text-sm text-muted-foreground">This assessment has no questions yet.</p>;
  }

  const isLast = idx === total - 1;
  const canProceed = currentValue != null && currentValue !== "";

  async function handleSubmit() {
    if (answeredCount < total) {
      toast.error(`Answer all ${total} questions before submitting (${answeredCount}/${total}).`);
      return;
    }
    setSubmitting(true);
    try {
      await finish({ data: { assignmentId } });
      toast.success("Assessment submitted. Generating your AI report…");
      qc.invalidateQueries({ queryKey: ["my-assignments"] });
      navigate({ to: "/report/$assignmentId", params: { assignmentId } });
    } catch (e: any) {
      toast.error(e?.message ?? "Failed to submit");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-6">
        <p className="text-sm text-muted-foreground">
          {data.assign.questionnaires?.title} · {current?.question_categories?.name ?? ""}
        </p>
        <div className="mt-3 flex items-center gap-3">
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
          <QuestionInput question={current} value={currentValue} onChange={saveAnswer} />
        </CardContent>
        <CardFooter className="flex items-center justify-between">
          <Button variant="ghost" onClick={() => setIdx(Math.max(0, idx - 1))} disabled={idx === 0}>
            Previous
          </Button>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            {saving && (
              <>
                <Loader2 className="h-3 w-3 animate-spin" /> Saving…
              </>
            )}
          </div>
          {isLast ? (
            <Button onClick={handleSubmit} disabled={submitting || answeredCount < total}>
              {submitting ? "Submitting…" : "Submit assessment"}
            </Button>
          ) : (
            <Button onClick={() => setIdx(Math.min(total - 1, idx + 1))} disabled={!canProceed}>
              Next
            </Button>
          )}
        </CardFooter>
      </Card>
    </div>
  );
}

function QuestionInput({
  question,
  value,
  onChange,
}: {
  question: any;
  value: any;
  onChange: (v: any) => void;
}) {
  const opts: any = question.options ?? {};

  if (question.type === "multiple_choice") {
    const choices: string[] = opts.choices ?? [];
    return (
      <RadioGroup value={value ?? ""} onValueChange={onChange} className="space-y-2">
        {choices.map((c, i) => (
          <label
            key={i}
            className="flex cursor-pointer items-center gap-3 rounded-md border border-border p-3 hover:bg-accent"
          >
            <RadioGroupItem value={c} id={`opt-${i}`} />
            <span className="text-sm">{c}</span>
          </label>
        ))}
      </RadioGroup>
    );
  }

  if (question.type === "scale") {
    const min = Number(opts.min ?? 1);
    const max = Number(opts.max ?? 5);
    const v = typeof value === "number" ? value : min;
    return (
      <div>
        <div className="mb-2 flex justify-between text-xs text-muted-foreground">
          <span>{opts.min_label ?? "Strongly disagree"}</span>
          <span>{opts.max_label ?? "Strongly agree"}</span>
        </div>
        <Slider
          value={[v]}
          min={min}
          max={max}
          step={1}
          onValueChange={(vals) => onChange(vals[0])}
        />
        <p className="mt-3 text-center text-sm font-medium">{v}</p>
      </div>
    );
  }

  if (question.type === "boolean") {
    return (
      <RadioGroup value={value == null ? "" : String(value)} onValueChange={(v) => onChange(v === "true")} className="flex gap-3">
        {[
          { l: "Yes", v: "true" },
          { l: "No", v: "false" },
        ].map((c) => (
          <label key={c.v} className="flex flex-1 cursor-pointer items-center gap-3 rounded-md border border-border p-3 hover:bg-accent">
            <RadioGroupItem value={c.v} id={c.v} />
            <span className="text-sm">{c.l}</span>
          </label>
        ))}
      </RadioGroup>
    );
  }

  if (question.type === "multi_select") {
    const choices: string[] = opts.choices ?? [];
    const arr: string[] = Array.isArray(value) ? value : [];
    return (
      <div className="space-y-2">
        {choices.map((c, i) => {
          const checked = arr.includes(c);
          return (
            <label key={i} className="flex cursor-pointer items-center gap-3 rounded-md border border-border p-3 hover:bg-accent">
              <Checkbox
                checked={checked}
                onCheckedChange={(v) => {
                  const next = v ? [...arr, c] : arr.filter((x) => x !== c);
                  onChange(next);
                }}
              />
              <span className="text-sm">{c}</span>
            </label>
          );
        })}
      </div>
    );
  }

  if (question.type === "short_text") {
    return (
      <Input
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
        onBlur={(e) => onChange(e.target.value)}
        placeholder="Type your answer…"
      />
    );
  }

  // long_text / default
  return (
    <Textarea
      rows={5}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value)}
      onBlur={(e) => onChange(e.target.value)}
      placeholder="Share your thoughts…"
    />
  );
}