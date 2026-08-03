import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { Copy, BarChart3, XCircle, RefreshCw, Lock, Rocket } from "lucide-react";
import {
  getMyRole,
  listMyQuestionnaires,
  closeQuestionnaire,
  reopenQuestionnaire,
  setInvitationTarget,
  unlockAiFeedback,
} from "@/lib/admin.functions";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({ meta: [{ title: "Dashboard — Insight" }] }),
  component: Dashboard,
});

function Dashboard() {
  const { user } = Route.useRouteContext();
  const qc = useQueryClient();
  const getRole = useServerFn(getMyRole);
  const fetchMine = useServerFn(listMyQuestionnaires);
  const close = useServerFn(closeQuestionnaire);
  const reopen = useServerFn(reopenQuestionnaire);
  const setTarget = useServerFn(setInvitationTarget);
  const unlock = useServerFn(unlockAiFeedback);

  const { data: roleData } = useQuery({
    queryKey: ["my-role", user.id],
    queryFn: () => getRole(),
    staleTime: 60_000,
  });
  const isAdmin = roleData?.role === "admin";

  const { data: mine } = useQuery({
    queryKey: ["my-questionnaires", user.id],
    queryFn: () => fetchMine(),
    refetchInterval: 10000,
  });
  const items = mine?.questionnaires ?? [];

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Your questionnaires</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {isAdmin
              ? "Questionnaires assigned to you or started by you. Use the admin console to build new ones and assign them to other users."
              : "Questionnaires assigned to you or that you started yourself. Share the link, monitor anonymous responses, then end the collection to get your AI report."}
          </p>
        </div>
        <Link to="/start">
          <Button><Rocket className="mr-2 h-4 w-4" /> Start new questionnaire</Button>
        </Link>
      </div>

      {items.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center py-16 text-center">
            <div className="mb-4 h-12 w-12 rounded-full bg-muted" />
            <h3 className="font-medium">Nothing here yet</h3>
            <p className="mt-1 max-w-sm text-sm text-muted-foreground">
              Start one yourself from a ready-made template, or wait for an administrator to assign one to you.
            </p>
            <div className="mt-4">
              <Link to="/start">
                <Button><Rocket className="mr-2 h-4 w-4" /> Browse templates</Button>
              </Link>
            </div>
            {isAdmin && (
              <div className="mt-4">
                <Link to="/admin">
                  <Button variant="outline">Open admin console</Button>
                </Link>
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3">
          {items.map((q: any) => (
            <MyQuestionnaireCard
              key={q.id}
              q={q}
              onClose={async () => {
                if (!confirm("End this questionnaire? No new responses will be accepted and your AI report will be generated now.")) return;
                const t = toast.loading("Ending and generating your AI report…");
                try {
                  const res: any = await close({ data: { questionnaireId: q.id } });
                  if (res?.paymentRequired) {
                    toast.success("Collection ended. Unlock AI feedback to generate your report.", { id: t });
                  } else {
                    toast.success("Report is ready.", { id: t });
                  }
                  qc.invalidateQueries({ queryKey: ["my-questionnaires", user.id] });
                } catch (e: any) {
                  toast.error(e?.message ?? "Failed", { id: t });
                }
              }}
              onUnlock={async () => {
                if (!confirm("Unlock AI feedback for this questionnaire?")) return;
                const t = toast.loading("Unlocking and generating your AI report…");
                try {
                  await unlock({ data: { questionnaireId: q.id } });
                  toast.success("AI feedback unlocked.", { id: t });
                  qc.invalidateQueries({ queryKey: ["my-questionnaires", user.id] });
                } catch (e: any) {
                  toast.error(e?.message ?? "Failed", { id: t });
                }
              }}
              onReopen={async () => {
                try {
                  await reopen({ data: { questionnaireId: q.id } });
                  qc.invalidateQueries({ queryKey: ["my-questionnaires", user.id] });
                  toast.success("Reopened.");
                } catch (e: any) {
                  toast.error(e?.message ?? "Failed");
                }
              }}
              onSetTarget={async (target: number) => {
                try {
                  await setTarget({ data: { questionnaireId: q.id, target } });
                  qc.invalidateQueries({ queryKey: ["my-questionnaires", user.id] });
                } catch (e: any) {
                  toast.error(e?.message ?? "Failed");
                }
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function MyQuestionnaireCard({ q, onClose, onReopen, onSetTarget, onUnlock }: any) {
  const [targetInput, setTargetInput] = useState(String(q.invitation_target ?? 0));
  const publicBase =
    (import.meta.env.VITE_PUBLIC_APP_URL as string | undefined)?.replace(/\/$/, "") ||
    (typeof window !== "undefined" ? window.location.origin : "");
  const shareUrl = `${publicBase}/q/${q.share_token}`;
  const target = q.invitation_target ?? 0;
  const completed = q.completed_responses ?? 0;
  const total = q.total_responses ?? 0;
  const inProgress = Math.max(0, total - completed);
  const percent = target > 0 ? Math.min(100, Math.round((completed / target) * 100)) : 0;
  const isClosed = q.status === "closed";
  const selfService = q.creation_method === "self_service";
  const locked = q.payment_status === "unpaid";
  const minRequired = Math.max(0, q.min_required_responses ?? 0);
  const reportUnlocked = minRequired === 0 || completed >= minRequired;
  const minPercent = minRequired > 0 ? Math.min(100, Math.round((completed / minRequired) * 100)) : 0;

  return (
    <Card>
      <CardContent className="space-y-3 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="font-medium">{q.title}</p>
              <Badge variant={isClosed ? "secondary" : "default"}>{isClosed ? "Closed" : "Active"}</Badge>
              <Badge variant="outline">{selfService ? "Self-service" : "Assigned by admin"}</Badge>
              <span className="text-xs text-muted-foreground">{q.question_count} questions</span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Created {new Date(q.created_at).toLocaleDateString()}
              {q.expires_at ? <> · expires {new Date(q.expires_at).toLocaleDateString()}</> : null}
            </p>
            {q.description && <p className="mt-1 text-sm text-muted-foreground">{q.description}</p>}
          </div>
          <div className="flex flex-wrap gap-1">
            {!reportUnlocked ? (
              isClosed ? (
                <Button size="sm" variant="outline" onClick={onReopen}>
                  <RefreshCw className="mr-2 h-4 w-4" /> Reopen
                </Button>
              ) : null
            ) : locked ? (
              <>
                <Button size="sm" onClick={onUnlock}>
                  <Lock className="mr-2 h-4 w-4" /> Unlock AI feedback
                </Button>
                {!isClosed && (
                  <Button size="sm" variant="destructive" onClick={onClose}>
                    <XCircle className="mr-2 h-4 w-4" /> End collection
                  </Button>
                )}
              </>
            ) : isClosed ? (
              <>
                <Link to="/report/$questionnaireId" params={{ questionnaireId: q.id }}>
                  <Button size="sm"><BarChart3 className="mr-2 h-4 w-4" /> View report</Button>
                </Link>
                <Button size="sm" variant="outline" onClick={onReopen}>
                  <RefreshCw className="mr-2 h-4 w-4" /> Reopen
                </Button>
              </>
            ) : (
              <Button size="sm" variant="destructive" onClick={onClose}>
                <XCircle className="mr-2 h-4 w-4" /> End & get report
              </Button>
            )}
          </div>
        </div>

        {minRequired > 0 && (
          <div className="rounded-lg border border-border bg-muted/40 p-3">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm text-muted-foreground">Responses received</span>
              <span className="text-sm font-medium">
                {completed} / {minRequired}
              </span>
            </div>
            <Progress value={minPercent} className="h-2" />
            <p className="mt-2 text-xs text-muted-foreground">
              {reportUnlocked
                ? `Minimum reached — your AI report options are now available.`
                : `Waiting for more responses (${completed}/${minRequired} completed). Your AI report will become available after at least ${minRequired} completed anonymous responses.`}
            </p>
          </div>
        )}

        {locked && reportUnlocked && (
          <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            AI feedback and the PDF report for this questionnaire are locked until payment. Collecting responses and
            sharing your link stay free.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <code className="max-w-md truncate rounded bg-muted px-2 py-1 text-xs">{shareUrl}</code>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              navigator.clipboard.writeText(shareUrl);
              toast.success("Share link copied");
            }}
          >
            <Copy className="mr-2 h-4 w-4" /> Copy link
          </Button>
        </div>

        <div className="grid gap-3 rounded-lg border border-border p-3 md:grid-cols-[1fr_auto]">
          <div>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="text-muted-foreground">
                {completed} completed · {inProgress} in progress{target > 0 ? ` · target ${target}` : ""}
              </span>
              <span className="font-medium">
                {target > 0 ? `${percent}%` : `${completed} responses`}
              </span>
            </div>
            <Progress value={target > 0 ? percent : Math.min(100, completed * 5)} className="h-2" />
          </div>
          <div className="flex items-end gap-2">
            <div className="w-28">
              <Label className="text-xs">Target</Label>
              <Input
                type="number"
                min={0}
                value={targetInput}
                onChange={(e) => setTargetInput(e.target.value)}
              />
            </div>
            <Button size="sm" variant="outline" onClick={() => onSetTarget(Number(targetInput) || 0)}>
              Save
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
