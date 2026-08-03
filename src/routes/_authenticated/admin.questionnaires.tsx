import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  listQuestions,
  listQuestionnaires,
  createQuestionnaire,
  closeQuestionnaire,
  reopenQuestionnaire,
  deleteQuestionnaire,
  setInvitationTarget,
  searchUsers,
  listTemplates,
  unlockAiFeedback,
} from "@/lib/admin.functions";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter,
} from "@/components/ui/dialog";
import { useState } from "react";
import { useEffect } from "react";
import { toast } from "sonner";
import { Copy, BarChart3, XCircle, RefreshCw, Trash2, Lock } from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/questionnaires")({
  component: QuestionnairesAdmin,
});

function QuestionnairesAdmin() {
  const qc = useQueryClient();
  const fetchQ = useServerFn(listQuestionnaires);
  const fetchQuestions = useServerFn(listQuestions);
  const create = useServerFn(createQuestionnaire);
  const close = useServerFn(closeQuestionnaire);
  const reopen = useServerFn(reopenQuestionnaire);
  const del = useServerFn(deleteQuestionnaire);
  const setTarget = useServerFn(setInvitationTarget);
  const search = useServerFn(searchUsers);
  const unlock = useServerFn(unlockAiFeedback);
  const fetchTemplates = useServerFn(listTemplates);

  const { data: qData } = useQuery({
    queryKey: ["admin-questionnaires"],
    queryFn: () => fetchQ(),
    refetchInterval: 10000, // live response counter
  });
  const { data: qsData } = useQuery({
    queryKey: ["admin-questions"],
    queryFn: () => fetchQuestions(),
  });
  const { data: tplData } = useQuery({
    queryKey: ["admin-templates"],
    queryFn: () => fetchTemplates(),
  });

  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [assignedTo, setAssignedTo] = useState<{ id: string; label: string } | null>(null);
  const [userQuery, setUserQuery] = useState("");
  const [userResults, setUserResults] = useState<Array<{ id: string; email: string | null; full_name: string | null }>>([]);
  const [expiresAt, setExpiresAt] = useState("");
  const [selectedTemplates, setSelectedTemplates] = useState<Set<string>>(new Set());
  const [questionSearch, setQuestionSearch] = useState("");
  const [filterUser, setFilterUser] = useState("");
  const [filterTemplate, setFilterTemplate] = useState("all");
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterMethod, setFilterMethod] = useState("all");
  const [filterFrom, setFilterFrom] = useState("");
  const [filterTo, setFilterTo] = useState("");

  const all = qData?.questionnaires ?? [];
  const publicTemplateTitles = Array.from(
    new Set(all.map((q: any) => q.public_template_title).filter(Boolean)),
  ) as string[];
  const filtered = all.filter((q: any) => {
    const u = filterUser.trim().toLowerCase();
    if (u) {
      const label = `${q.assignee?.full_name ?? ""} ${q.assignee?.email ?? ""}`.toLowerCase();
      if (!label.includes(u)) return false;
    }
    if (filterTemplate !== "all" && (q.public_template_title ?? "") !== filterTemplate) return false;
    if (filterStatus !== "all" && q.status !== filterStatus) return false;
    if (filterMethod !== "all" && (q.creation_method ?? "admin") !== filterMethod) return false;
    if (filterFrom && new Date(q.created_at) < new Date(filterFrom)) return false;
    if (filterTo && new Date(q.created_at) > new Date(`${filterTo}T23:59:59`)) return false;
    return true;
  });

  function toggleTemplate(tpl: any, on: boolean) {
    const nextTpl = new Set(selectedTemplates);
    const nextSel = new Set(selected);
    const ids = (tpl.questions ?? []).map((q: any) => q.id);
    if (on) {
      nextTpl.add(tpl.id);
      ids.forEach((id: string) => nextSel.add(id));
    } else {
      nextTpl.delete(tpl.id);
      // Keep questions still covered by another selected template.
      const keep = new Set<string>();
      (tplData?.templates ?? []).forEach((t: any) => {
        if (t.id !== tpl.id && nextTpl.has(t.id)) (t.questions ?? []).forEach((q: any) => keep.add(q.id));
      });
      ids.forEach((id: string) => { if (!keep.has(id)) nextSel.delete(id); });
    }
    setSelectedTemplates(nextTpl);
    setSelected(nextSel);
  }

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(async () => {
      try {
        const r = await search({ data: { query: userQuery } });
        setUserResults(r.users);
      } catch { /* ignore */ }
    }, 200);
    return () => clearTimeout(t);
  }, [userQuery, open, search]);

  async function handleCreate() {
    if (!assignedTo) {
      toast.error("Please assign the questionnaire to a registered user.");
      return;
    }
    setBusy(true);
    try {
      await create({
        data: {
          title,
          description,
          questionIds: Array.from(selected),
          assignedTo: assignedTo.id,
          expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
        },
      });
      toast.success("Questionnaire created");
      setOpen(false); setTitle(""); setDescription(""); setSelected(new Set());
      setSelectedTemplates(new Set()); setQuestionSearch("");
      setAssignedTo(null); setUserQuery(""); setExpiresAt("");
      qc.invalidateQueries({ queryKey: ["admin-questionnaires"] });
    } catch (e: any) {
      toast.error(e?.message ?? "Failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-medium">Questionnaires</h2>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild><Button>New questionnaire</Button></DialogTrigger>
          <DialogContent className="max-h-[80vh] max-w-2xl overflow-y-auto">
            <DialogHeader><DialogTitle>New questionnaire</DialogTitle></DialogHeader>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>Title</Label>
                <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Team Behavioral Assessment" />
              </div>
              <div className="space-y-2">
                <Label>Description</Label>
                <Textarea value={description} onChange={(e) => setDescription(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Assign to registered user *</Label>
                {assignedTo ? (
                  <div className="flex items-center justify-between rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
                    <span>{assignedTo.label}</span>
                    <Button size="sm" variant="ghost" onClick={() => setAssignedTo(null)}>Change</Button>
                  </div>
                ) : (
                  <>
                    <Input
                      placeholder="Search by email or full name"
                      value={userQuery}
                      onChange={(e) => setUserQuery(e.target.value)}
                    />
                    <div className="max-h-40 overflow-y-auto rounded-md border border-border">
                      {userResults.length === 0 && (
                        <p className="p-3 text-xs text-muted-foreground">No matches. Type to search registered users.</p>
                      )}
                      {userResults.map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-accent"
                          onClick={() => setAssignedTo({
                            id: u.id,
                            label: u.full_name ? `${u.full_name} (${u.email ?? "—"})` : (u.email ?? u.id),
                          })}
                        >
                          <span>{u.full_name ?? "(no name)"}</span>
                          <span className="text-xs text-muted-foreground">{u.email}</span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
              <div className="space-y-2">
                <Label>Expires at (optional)</Label>
                <Input type="datetime-local" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Select questions ({selected.size} selected)</Label>
                <p className="text-xs text-muted-foreground">
                  Pick one or more templates to load their questions instantly, then fine-tune below.
                </p>
                <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border border-border p-2">
                  {(tplData?.templates ?? []).map((t: any) => (
                    <label key={t.id} className="flex items-center gap-2 rounded p-2 hover:bg-accent">
                      <Checkbox
                        checked={selectedTemplates.has(t.id)}
                        onCheckedChange={(v) => toggleTemplate(t, Boolean(v))}
                      />
                      <span className="text-sm">{t.name}</span>
                      <span className="text-xs text-muted-foreground">{t.question_count} questions</span>
                    </label>
                  ))}
                  {(tplData?.templates ?? []).length === 0 && (
                    <p className="p-3 text-xs text-muted-foreground">
                      No templates yet. Create some on the Question Templates page to speed this up.
                    </p>
                  )}
                </div>
                <Input
                  placeholder="Search questions…"
                  value={questionSearch}
                  onChange={(e) => setQuestionSearch(e.target.value)}
                />
                <div className="max-h-72 space-y-1 overflow-y-auto rounded-md border border-border p-2">
                  {(qsData?.questions ?? [])
                    .filter((q: any) =>
                      !questionSearch.trim() ||
                      q.prompt.toLowerCase().includes(questionSearch.trim().toLowerCase()),
                    )
                    .map((q: any) => (
                    <label key={q.id} className="flex items-start gap-2 rounded p-2 hover:bg-accent">
                      <Checkbox
                        checked={selected.has(q.id)}
                        onCheckedChange={(v) => {
                          const next = new Set(selected);
                          if (v) next.add(q.id); else next.delete(q.id);
                          setSelected(next);
                        }}
                      />
                      <span className="text-sm">
                        <span className="text-xs text-muted-foreground">[{q.type}]</span> {q.prompt}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
              <Button onClick={handleCreate} disabled={busy || !title.trim() || selected.size === 0 || !assignedTo}>
                {busy ? "Creating…" : "Create"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <div className="grid gap-3">
        <Card>
          <CardContent className="grid gap-3 py-4 md:grid-cols-3 lg:grid-cols-6">
            <div className="space-y-1">
              <Label className="text-xs">User</Label>
              <Input placeholder="Name or email" value={filterUser} onChange={(e) => setFilterUser(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Public template</Label>
              <select
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                value={filterTemplate}
                onChange={(e) => setFilterTemplate(e.target.value)}
              >
                <option value="all">All</option>
                {publicTemplateTitles.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Status</Label>
              <select
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
              >
                <option value="all">All</option>
                <option value="open">Open</option>
                <option value="closed">Closed</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Created via</Label>
              <select
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                value={filterMethod}
                onChange={(e) => setFilterMethod(e.target.value)}
              >
                <option value="all">All</option>
                <option value="admin">Admin assignment</option>
                <option value="self_service">Self-service</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">From</Label>
              <Input type="date" value={filterFrom} onChange={(e) => setFilterFrom(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">To</Label>
              <Input type="date" value={filterTo} onChange={(e) => setFilterTo(e.target.value)} />
            </div>
          </CardContent>
        </Card>

        {filtered.map((q: any) => (
          <QuestionnaireCard
            key={q.id}
            q={q}
            onClose={async () => {
              if (!confirm("Close this questionnaire? No new responses will be accepted and AI analysis will run now.")) return;
              const t = toast.loading("Closing and generating AI report…");
              try {
                const res: any = await close({ data: { questionnaireId: q.id } });
                toast.success(
                  res?.paymentRequired
                    ? "Closed. AI feedback is locked until the owner unlocks it."
                    : "Closed. Report is ready.",
                  { id: t },
                );
                qc.invalidateQueries({ queryKey: ["admin-questionnaires"] });
              } catch (e: any) {
                toast.error(e?.message ?? "Failed to close", { id: t });
              }
            }}
            onReopen={async () => {
              await reopen({ data: { questionnaireId: q.id } });
              qc.invalidateQueries({ queryKey: ["admin-questionnaires"] });
              toast.success("Reopened for new responses.");
            }}
            onDelete={async () => {
              if (!confirm("Delete this questionnaire and all responses? This cannot be undone.")) return;
              await del({ data: { questionnaireId: q.id } });
              qc.invalidateQueries({ queryKey: ["admin-questionnaires"] });
            }}
            onSetTarget={async (target: number) => {
              await setTarget({ data: { questionnaireId: q.id, target } });
              qc.invalidateQueries({ queryKey: ["admin-questionnaires"] });
            }}
            onUnlock={async () => {
              const t = toast.loading("Unlocking AI feedback…");
              try {
                await unlock({ data: { questionnaireId: q.id } });
                toast.success("Unlocked.", { id: t });
                qc.invalidateQueries({ queryKey: ["admin-questionnaires"] });
              } catch (e: any) {
                toast.error(e?.message ?? "Failed", { id: t });
              }
            }}
          />
        ))}
        {filtered.length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">No questionnaires match these filters.</p>
        )}
      </div>
    </div>
  );
}

function QuestionnaireCard({ q, onClose, onReopen, onDelete, onSetTarget, onUnlock }: any) {
  const [targetInput, setTargetInput] = useState(String(q.invitation_target ?? 0));
  const publicBase =
    (import.meta.env.VITE_PUBLIC_APP_URL as string | undefined)?.replace(/\/$/, "") ||
    (typeof window !== "undefined" ? window.location.origin : "");
  const shareUrl = `${publicBase}/q/${q.share_token}`;
  const target = q.invitation_target ?? 0;
  const completed = q.completed_responses ?? 0;
  const total = q.total_responses ?? 0;
  const percent = target > 0 ? Math.min(100, Math.round((completed / target) * 100)) : 0;
  const isClosed = q.status === "closed";
  const selfService = q.creation_method === "self_service";
  const locked = q.payment_status === "unpaid";
  const minRequired = Math.max(0, q.min_required_responses ?? 0);
  const reportUnlocked = minRequired === 0 || completed >= minRequired;
  const assignee = q.assignee;
  const assigneeLabel = assignee
    ? (assignee.full_name || assignee.email || "unassigned")
    : "unassigned";

  return (
    <Card>
      <CardContent className="space-y-3 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="font-medium">{q.title}</p>
              <Badge variant={isClosed ? "secondary" : "default"}>{q.status}</Badge>
              <Badge variant="outline">{selfService ? "Self-service" : "Admin"}</Badge>
              {q.public_template_title && <Badge variant="outline">{q.public_template_title}</Badge>}
              {locked && <Badge variant="secondary">AI locked</Badge>}
              {minRequired > 0 && (
                <Badge variant={reportUnlocked ? "default" : "secondary"}>
                  Report {reportUnlocked ? "available" : "locked"} · {completed}/{minRequired}
                </Badge>
              )}
              <span className="text-xs text-muted-foreground">{q.question_count} questions</span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Assigned to <span className="font-medium text-foreground">{assigneeLabel}</span>
              {q.expires_at ? <> · expires {new Date(q.expires_at).toLocaleDateString()}</> : null}
            </p>
            {q.description && <p className="mt-1 text-sm text-muted-foreground">{q.description}</p>}
          </div>
          <div className="flex flex-wrap gap-1">
            {locked && (
              <Button size="sm" variant="outline" onClick={onUnlock}>
                <Lock className="mr-2 h-4 w-4" /> Unlock AI
              </Button>
            )}
            {isClosed ? (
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
                <XCircle className="mr-2 h-4 w-4" /> Close & analyze
              </Button>
            )}
            <Button size="icon" variant="ghost" onClick={onDelete} title="Delete">
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        </div>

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
            <div className="mb-1 flex items-center justify-between text-sm">
              <span className="text-muted-foreground">
                {completed} / {target || "∞"} completed · {total} started
              </span>
              <span className="font-medium">
                {target > 0 ? `${percent}%` : `${completed} responses`}
              </span>
            </div>
            <Progress value={target > 0 ? percent : Math.min(100, completed * 5)} className="h-2" />
            <p className="mt-1 text-xs text-muted-foreground">
              Remaining: {Math.max(0, target - completed)}
            </p>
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
