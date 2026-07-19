import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { listQuestions, listQuestionnaires, createQuestionnaire } from "@/lib/admin.functions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/admin/questionnaires")({
  component: QuestionnairesAdmin,
});

function QuestionnairesAdmin() {
  const qc = useQueryClient();
  const fetchQ = useServerFn(listQuestionnaires);
  const fetchQuestions = useServerFn(listQuestions);
  const create = useServerFn(createQuestionnaire);

  const { data: qData } = useQuery({ queryKey: ["admin-questionnaires"], queryFn: () => fetchQ() });
  const { data: qsData } = useQuery({ queryKey: ["admin-questions"], queryFn: () => fetchQuestions() });

  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  async function handleCreate() {
    setBusy(true);
    try {
      await create({
        data: { title, description, questionIds: Array.from(selected) },
      });
      toast.success("Questionnaire created");
      setOpen(false); setTitle(""); setDescription(""); setSelected(new Set());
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
                <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Behavioral Assessment v1" />
              </div>
              <div className="space-y-2">
                <Label>Description</Label>
                <Textarea value={description} onChange={(e) => setDescription(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Select questions ({selected.size} selected)</Label>
                <div className="max-h-72 space-y-1 overflow-y-auto rounded-md border border-border p-2">
                  {(qsData?.questions ?? []).map((q: any) => (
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
              <Button onClick={handleCreate} disabled={busy || !title.trim() || selected.size === 0}>
                {busy ? "Creating…" : "Create"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <div className="grid gap-2">
        {(qData?.questionnaires ?? []).map((q: any) => (
          <Card key={q.id}>
            <CardHeader>
              <CardTitle className="text-base">{q.title}</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              {q.description}
              <p className="mt-1 text-xs">{q.questionnaire_questions?.[0]?.count ?? 0} questions</p>
            </CardContent>
          </Card>
        ))}
        {(qData?.questionnaires ?? []).length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">No questionnaires yet.</p>
        )}
      </div>
    </div>
  );
}