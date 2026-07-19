import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  listAllAssignments,
  listQuestionnaires,
  createAssignment,
  resetAssignment,
  deleteAssignment,
} from "@/lib/admin.functions";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { useState } from "react";
import { toast } from "sonner";
import { Copy, RotateCcw, Trash2 } from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/assignments")({
  component: AssignmentsAdmin,
});

function AssignmentsAdmin() {
  const qc = useQueryClient();
  const fetchList = useServerFn(listAllAssignments);
  const fetchQuestionnaires = useServerFn(listQuestionnaires);
  const create = useServerFn(createAssignment);
  const reset = useServerFn(resetAssignment);
  const del = useServerFn(deleteAssignment);

  const { data } = useQuery({ queryKey: ["admin-assignments"], queryFn: () => fetchList() });
  const { data: qs } = useQuery({ queryKey: ["admin-questionnaires"], queryFn: () => fetchQuestionnaires() });

  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [qid, setQid] = useState<string>("");
  const [expires, setExpires] = useState<string>("30");
  const [busy, setBusy] = useState(false);

  async function handleCreate() {
    setBusy(true);
    try {
      const res = await create({
        data: {
          questionnaireId: qid,
          userEmail: email,
          expiresInDays: expires ? Number(expires) : undefined,
        },
      });
      const link = `${window.location.origin}/invite/${res.assignment.token}`;
      await navigator.clipboard.writeText(link).catch(() => {});
      toast.success("Invitation link copied to clipboard");
      qc.invalidateQueries({ queryKey: ["admin-assignments"] });
      setOpen(false); setEmail("");
    } catch (e: any) {
      toast.error(e?.message ?? "Failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-medium">Assignments</h2>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild><Button>New assignment</Button></DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>Create assignment</DialogTitle></DialogHeader>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>User email</Label>
                <Input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="user must have signed up" />
              </div>
              <div className="space-y-2">
                <Label>Questionnaire</Label>
                <Select value={qid} onValueChange={setQid}>
                  <SelectTrigger><SelectValue placeholder="Select…" /></SelectTrigger>
                  <SelectContent>
                    {(qs?.questionnaires ?? []).map((q: any) => (
                      <SelectItem key={q.id} value={q.id}>{q.title}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Expires in (days) — blank for never</Label>
                <Input type="number" value={expires} onChange={(e) => setExpires(e.target.value)} />
              </div>
            </div>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
              <Button onClick={handleCreate} disabled={busy || !email || !qid}>
                {busy ? "Creating…" : "Create & copy link"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <div className="grid gap-2">
        {(data?.assignments ?? []).map((a: any) => {
          const link = typeof window !== "undefined" ? `${window.location.origin}/invite/${a.token}` : "";
          return (
            <Card key={a.id}>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate font-medium">{a.profile?.email ?? "(unknown user)"}</p>
                    <Badge variant="secondary">{a.status.replace("_", " ")}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {a.questionnaires?.title} · created {new Date(a.created_at).toLocaleDateString()}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  <code className="max-w-xs truncate rounded bg-muted px-2 py-1 text-xs">{link}</code>
                  <Button variant="ghost" size="icon" onClick={() => { navigator.clipboard.writeText(link); toast.success("Link copied"); }}>
                    <Copy className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={async () => {
                      if (!confirm("Reset this assignment? The user's answers will be preserved but they can retake and the report will regenerate.")) return;
                      await reset({ data: { assignmentId: a.id } });
                      qc.invalidateQueries({ queryKey: ["admin-assignments"] });
                      toast.success("Reset");
                    }}
                  >
                    <RotateCcw className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={async () => {
                      if (!confirm("Delete this assignment and its answers/report?")) return;
                      await del({ data: { id: a.id } });
                      qc.invalidateQueries({ queryKey: ["admin-assignments"] });
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          );
        })}
        {(data?.assignments ?? []).length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">No assignments yet.</p>
        )}
      </div>
    </div>
  );
}