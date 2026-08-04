import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { Copy, BarChart3, XCircle, RefreshCw, Lock, Rocket, CreditCard } from "lucide-react";
import {
  getMyRole,
  listMyQuestionnaires,
  closeQuestionnaire,
  reopenQuestionnaire,
  setInvitationTarget,
} from "@/lib/admin.functions";
import { getPaymentSettings, startReportCheckout, confirmCheckout, listMyPayments } from "@/lib/payments.functions";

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
  const startCheckout = useServerFn(startReportCheckout);
  const confirm_ = useServerFn(confirmCheckout);
  const fetchPaymentSettings = useServerFn(getPaymentSettings);
  const fetchMyPayments = useServerFn(listMyPayments);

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

  const { data: pay } = useQuery({ queryKey: ["payment-settings"], queryFn: () => fetchPaymentSettings() });
  const { data: myPayments } = useQuery({ queryKey: ["my-payments", user.id], queryFn: () => fetchMyPayments() });
  const paymentsByQuestionnaire = new Map<string, any>();
  for (const p of (myPayments?.payments ?? []) as any[]) {
    if (!paymentsByQuestionnaire.has(p.questionnaire_id)) paymentsByQuestionnaire.set(p.questionnaire_id, p);
  }
  const priceLabel =
    pay && pay.settings.payment_enabled && pay.settings.payment_required
      ? `${pay.price.toFixed(2)} ${pay.settings.currency}`
      : null;

  // Handle the return from Stripe Checkout.
  const handledRef = useRef(false);
  useEffect(() => {
    if (handledRef.current || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const state = params.get("checkout");
    const sessionId = params.get("session_id");
    if (!state || !sessionId) return;
    handledRef.current = true;
    window.history.replaceState({}, "", window.location.pathname);

    (async () => {
      if (state === "cancelled") {
        toast.error("Payment cancelled. You can retry any time — your responses are safe.");
        qc.invalidateQueries({ queryKey: ["my-payments", user.id] });
        return;
      }
      const t = toast.loading("Verifying your payment and generating your AI report…");
      try {
        const res: any = await confirm_({ data: { sessionId } });
        if (res?.status === "paid") toast.success("Payment confirmed — your AI report is ready.", { id: t });
        else if (res?.status === "failed") toast.error("Payment failed. You can retry payment.", { id: t });
        else toast.message("Payment is still processing. We'll unlock the report as soon as it clears.", { id: t });
      } catch (e: any) {
        toast.error(e?.message ?? "Could not verify payment", { id: t });
      } finally {
        qc.invalidateQueries({ queryKey: ["my-questionnaires", user.id] });
        qc.invalidateQueries({ queryKey: ["my-payments", user.id] });
      }
    })();
  }, [confirm_, qc, user.id]);

  const goToCheckout = async (questionnaireId: string) => {
    const t = toast.loading("Preparing checkout…");
    try {
      const res: any = await startCheckout({
        data: { questionnaireId, origin: typeof window !== "undefined" ? window.location.origin : undefined },
      });
      if (res?.paid) {
        toast.success("Your AI report is ready.", { id: t });
        qc.invalidateQueries({ queryKey: ["my-questionnaires", user.id] });
        return;
      }
      toast.dismiss(t);
      window.location.href = res.url;
    } catch (e: any) {
      toast.error(e?.message ?? "Failed to start checkout", { id: t });
    }
  };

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
              priceLabel={priceLabel}
              lastPayment={paymentsByQuestionnaire.get(q.id) ?? null}
              onClose={async () => {
                if (q.payment_status === "paid") {
                  if (!window.confirm("End this questionnaire? No new responses will be accepted and your AI report will be generated now.")) return;
                  const t = toast.loading("Ending and generating your AI report…");
                  try {
                    await close({ data: { questionnaireId: q.id } });
                    toast.success("Report is ready.", { id: t });
                    qc.invalidateQueries({ queryKey: ["my-questionnaires", user.id] });
                  } catch (e: any) {
                    toast.error(e?.message ?? "Failed", { id: t });
                  }
                  return;
                }
                if (
                  !window.confirm(
                    priceLabel
                      ? `End this questionnaire and continue to secure checkout (${priceLabel}) to generate your AI report?`
                      : "End this questionnaire and generate your AI report now?",
                  )
                )
                  return;
                await goToCheckout(q.id);
              }}
              onCheckout={() => goToCheckout(q.id)}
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

function MyQuestionnaireCard({ q, onClose, onReopen, onSetTarget, onCheckout, priceLabel, lastPayment }: any) {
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
  const paymentFailed = lastPayment?.status === "failed" && locked;
  const paymentPending = lastPayment?.status === "pending" && locked;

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
                <Button size="sm" onClick={onCheckout}>
                  {priceLabel ? <CreditCard className="mr-2 h-4 w-4" /> : <Lock className="mr-2 h-4 w-4" />}
                  {paymentFailed
                    ? "Retry payment"
                    : priceLabel
                      ? `Unlock AI report — ${priceLabel}`
                      : "Unlock AI feedback"}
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
          <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            {paymentFailed ? (
              <span className="text-destructive">
                Your last payment didn't go through, so no report was generated. Your responses are safe — use “Retry
                payment” whenever you're ready.
              </span>
            ) : paymentPending ? (
              <>Payment started but not completed yet. You can finish or retry checkout at any time.</>
            ) : (
              <>
                AI feedback and the PDF report for this questionnaire are locked
                {priceLabel ? <> until payment ({priceLabel})</> : <> until unlocked</>}. Collecting responses and
                sharing your link stay free.
              </>
            )}
          </div>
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
