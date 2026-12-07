import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  getDeveloperSettings,
  setSimulatorEnabled,
  runSimulation,
} from "@/lib/simulator.functions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/_authenticated/admin/developer")({
  head: () => ({ meta: [
    { title: "Developer Tools — Insight" },
    { name: "description", content: "Internal administrator tools for testing Insight questionnaires." },
    { property: "og:title", content: "Developer Tools — Insight" },
    { property: "og:description", content: "Internal administrator tools for testing Insight questionnaires." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: DeveloperTools,
});

const RATING_HINTS: Record<number, string> = {
  20: "Outstanding person with very few weaknesses",
  15: "Above average",
  10: "Average",
  5: "Noticeable weaknesses",
  1: "Severe behavioural and interpersonal problems",
};

function ratingLabel(v: number) {
  const keys = [20, 15, 10, 5, 1];
  const nearest = keys.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a), 10);
  return RATING_HINTS[nearest];
}

function DeveloperTools() {
  const qc = useQueryClient();
  const fetchSettings = useServerFn(getDeveloperSettings);
  const toggle = useServerFn(setSimulatorEnabled);
  const simulate = useServerFn(runSimulation);

  const { data: settings } = useQuery({
    queryKey: ["developer-settings"],
    queryFn: () => fetchSettings(),
  });
  const enabled = Boolean(settings?.simulator_enabled);

  const toggleMut = useMutation({
    mutationFn: (next: boolean) => toggle({ data: { enabled: next } }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["developer-settings"] });
      toast.success(r.simulator_enabled ? "Simulator enabled" : "Simulator disabled");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const [target, setTarget] = useState("");
  const [count, setCount] = useState(5);
  const [rating, setRating] = useState(10);
  const [seed, setSeed] = useState("");
  const [result, setResult] = useState<any>(null);

  const runMut = useMutation({
    mutationFn: () => simulate({ data: { target, count, rating, seed } }),
    onSuccess: (r) => {
      setResult(r);
      toast.success(`${r.submitted}/${r.requested} simulated responses submitted`);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle className="text-base">Enable Simulator</CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">
              Internal testing only. When off, the simulator UI is hidden and its endpoints refuse to run.
            </p>
          </div>
          <Switch
            checked={enabled}
            onCheckedChange={(v) => toggleMut.mutate(v)}
            disabled={toggleMut.isPending}
          />
        </CardHeader>
      </Card>

      {!enabled ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            The AI Response Simulator is turned off.
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">AI Response Simulator</CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">
              Generates realistic anonymous respondents and submits them through the normal questionnaire flow.
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label>Questionnaire link or ID</Label>
              <Input
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                placeholder="https://…/q/ABC123 or a questionnaire ID"
              />
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label>Number of simulated respondents (1–100)</Label>
                <Input
                  type="number"
                  min={1}
                  max={100}
                  value={count}
                  onChange={(e) => setCount(Number(e.target.value))}
                />
              </div>
              <div className="space-y-2">
                <Label>
                  Overall person rating: <span className="font-semibold">{rating}</span>/20
                </Label>
                <Slider
                  value={[rating]}
                  min={1}
                  max={20}
                  step={1}
                  onValueChange={(v) => setRating(v[0])}
                />
                <p className="text-xs text-muted-foreground">{ratingLabel(rating)}</p>
              </div>
            </div>

            <div className="space-y-2">
              <Label>Personality seed (optional)</Label>
              <Textarea
                rows={2}
                value={seed}
                onChange={(e) => setSeed(e.target.value)}
                placeholder="e.g. Charismatic but impulsive"
              />
              <div className="flex flex-wrap gap-1">
                {[
                  "Responsible but introverted",
                  "Charismatic but impulsive",
                  "Excellent leader with poor empathy",
                  "Intelligent but indecisive",
                  "Emotionally stable but passive",
                  "Highly ambitious but arrogant",
                ].map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSeed(s)}
                    className="rounded-full border border-border px-2 py-1 text-xs text-muted-foreground hover:bg-accent"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            <Button onClick={() => runMut.mutate()} disabled={runMut.isPending || !target.trim()}>
              {runMut.isPending ? "Simulating…" : "Run simulation"}
            </Button>
            {runMut.isPending && (
              <p className="text-xs text-muted-foreground">
                Generating {count} independent respondents — this can take a while for large batches.
              </p>
            )}

            {result && (
              <div className="rounded-md border border-border p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">{result.questionnaire.title}</Badge>
                  <span>
                    {result.submitted}/{result.requested} responses submitted · {result.questions} questions
                  </span>
                </div>
                {result.errors?.length > 0 && (
                  <ul className="mt-2 list-disc pl-5 text-xs text-destructive">
                    {result.errors.map((e: string, i: number) => (
                      <li key={i}>{e}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}