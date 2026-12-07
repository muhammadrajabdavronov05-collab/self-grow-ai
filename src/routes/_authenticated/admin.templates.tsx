import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { listTemplates, upsertTemplate, deleteTemplate, duplicateTemplate } from "@/lib/admin.functions";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger, DialogDescription,
} from "@/components/ui/dialog";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Pencil, Trash2, Copy, ChevronDown, ChevronUp } from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/templates")({
  head: () => ({
    meta: [
      { title: "Question Templates — Insight Admin" },
      { name: "description", content: "Build reusable questionnaire templates from question packs and individual questions to publish assessments in seconds." },
      { property: "og:title", content: "Question Templates — Insight Admin" },
      { property: "og:description", content: "Reusable questionnaire blueprints built from question packs." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: TemplatesAdmin,
});

function TemplatesAdmin() {
  const qc = useQueryClient();
  const fetch = useServerFn(listTemplates);
  const dup = useServerFn(duplicateTemplate);
  const del = useServerFn(deleteTemplate);
  const { data } = useQuery({ queryKey: ["admin-templates"], queryFn: () => fetch() });

  const templates = data?.templates ?? [];
  const packs = data?.packs ?? [];
  const questions = data?.questions ?? [];

  function invalidate() {
    qc.invalidateQueries({ queryKey: ["admin-templates"] });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-medium">Question Templates ({templates.length})</h2>
          <p className="text-sm text-muted-foreground">
            Combine packs into reusable blueprints, then build questionnaires from them in one click.
          </p>
        </div>
        <TemplateDialog packs={packs} questions={questions} onSaved={invalidate} />
      </div>

      <div className="space-y-3">
        {templates.map((t: any) => (
          <TemplateCard
            key={t.id}
            template={t}
            packs={packs}
            questions={questions}
            onChanged={invalidate}
            onDuplicate={async () => {
              try {
                await dup({ data: { id: t.id } });
                toast.success("Template duplicated");
                invalidate();
              } catch (e: any) { toast.error(e?.message ?? "Failed"); }
            }}
            onDelete={async () => {
              if (!confirm(`Delete template “${t.name}”? Questions and packs are not affected.`)) return;
              try {
                await del({ data: { id: t.id } });
                toast.success("Template deleted");
                invalidate();
              } catch (e: any) { toast.error(e?.message ?? "Failed"); }
            }}
          />
        ))}
        {templates.length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No templates yet. Create one from your question packs.
          </p>
        )}
      </div>
    </div>
  );
}

function TemplateCard({ template, packs, questions, onChanged, onDuplicate, onDelete }: any) {
  const [expanded, setExpanded] = useState(false);
  const packNames = (template.pack_ids ?? [])
    .map((id: string) => packs.find((p: any) => p.id === id)?.name)
    .filter(Boolean);

  return (
    <Card>
      <CardContent className="space-y-3 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-medium">{template.name}</p>
              <Badge variant="secondary">{template.question_count} questions</Badge>
              {packNames.map((n: string) => <Badge key={n} variant="outline">{n}</Badge>)}
            </div>
            {template.description && <p className="mt-1 text-sm text-muted-foreground">{template.description}</p>}
          </div>
          <div className="flex gap-1">
            <TemplateDialog template={template} packs={packs} questions={questions} onSaved={onChanged} />
            <Button variant="ghost" size="icon" onClick={onDuplicate}><Copy className="h-4 w-4" /></Button>
            <Button variant="ghost" size="icon" onClick={() => setExpanded((v) => !v)}>
              {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </Button>
            <Button variant="ghost" size="icon" onClick={onDelete}><Trash2 className="h-4 w-4" /></Button>
          </div>
        </div>
        {expanded && (
          <ul className="space-y-1 border-t border-border pt-3">
            {(template.questions ?? []).map((q: any) => (
              <li key={q.id} className="rounded-md border border-border px-3 py-2 text-sm">
                <span className="text-xs text-muted-foreground">[{q.type}]</span> {q.prompt}
              </li>
            ))}
            {(template.questions ?? []).length === 0 && (
              <li className="py-4 text-center text-xs text-muted-foreground">This template is empty.</li>
            )}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function TemplateDialog({ template, packs, questions, onSaved }: {
  template?: any; packs: any[]; questions: any[]; onSaved: () => void;
}) {
  const save = useServerFn(upsertTemplate);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(template?.name ?? "");
  const [description, setDescription] = useState(template?.description ?? "");
  const [packIds, setPackIds] = useState<Set<string>>(new Set(template?.pack_ids ?? []));
  const [manualIds, setManualIds] = useState<Set<string>>(new Set(template?.manual_question_ids ?? []));
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);

  const fromPacks = useMemo(() => {
    const ids = new Set<string>();
    questions.forEach((q: any) => { if (q.pack_id && packIds.has(q.pack_id)) ids.add(q.id); });
    return ids;
  }, [questions, packIds]);

  const totalCount = useMemo(() => {
    const s = new Set<string>(fromPacks);
    manualIds.forEach((id) => s.add(id));
    return s.size;
  }, [fromPacks, manualIds]);

  const manualCandidates = useMemo(() => {
    const s = search.trim().toLowerCase();
    return questions.filter((q: any) => {
      if (fromPacks.has(q.id)) return false;
      if (s && !q.prompt.toLowerCase().includes(s)) return false;
      return true;
    });
  }, [questions, fromPacks, search]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {template ? (
          <Button variant="ghost" size="icon"><Pencil className="h-4 w-4" /></Button>
        ) : (
          <Button>New template</Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{template ? "Edit template" : "New question template"}</DialogTitle>
          <DialogDescription>
            Select packs to include every question inside them, then optionally add individual questions.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Name</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Standard 50-question assessment" />
          </div>
          <div className="space-y-2">
            <Label>Description (optional)</Label>
            <Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Question packs ({packIds.size} selected)</Label>
            <div className="max-h-48 space-y-1 overflow-y-auto rounded-md border border-border p-2">
              {packs.map((p: any) => {
                const count = questions.filter((q: any) => q.pack_id === p.id).length;
                return (
                  <label key={p.id} className="flex items-center gap-2 rounded p-2 hover:bg-accent">
                    <Checkbox
                      checked={packIds.has(p.id)}
                      onCheckedChange={(v) => {
                        const next = new Set(packIds);
                        if (v) next.add(p.id); else next.delete(p.id);
                        setPackIds(next);
                      }}
                    />
                    <span className="text-sm">{p.name}</span>
                    <span className="text-xs text-muted-foreground">{count} questions</span>
                  </label>
                );
              })}
              {packs.length === 0 && (
                <p className="py-4 text-center text-xs text-muted-foreground">No packs yet.</p>
              )}
            </div>
          </div>
          <div className="space-y-2">
            <Label>Additional individual questions ({manualIds.size} selected)</Label>
            <Input placeholder="Search questions…" value={search} onChange={(e) => setSearch(e.target.value)} />
            <div className="max-h-56 space-y-1 overflow-y-auto rounded-md border border-border p-2">
              {manualCandidates.map((q: any) => (
                <label key={q.id} className="flex items-start gap-2 rounded p-2 hover:bg-accent">
                  <Checkbox
                    checked={manualIds.has(q.id)}
                    onCheckedChange={(v) => {
                      const next = new Set(manualIds);
                      if (v) next.add(q.id); else next.delete(q.id);
                      setManualIds(next);
                    }}
                  />
                  <span className="text-sm">
                    <span className="text-xs text-muted-foreground">[{q.type}]</span> {q.prompt}
                  </span>
                </label>
              ))}
              {manualCandidates.length === 0 && (
                <p className="py-4 text-center text-xs text-muted-foreground">Nothing left to add.</p>
              )}
            </div>
          </div>
          <p className="text-sm text-muted-foreground">Template total: {totalCount} question(s)</p>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          <Button
            disabled={busy || !name.trim()}
            onClick={async () => {
              setBusy(true);
              try {
                await save({
                  data: {
                    id: template?.id,
                    name,
                    description,
                    packIds: Array.from(packIds),
                    questionIds: Array.from(manualIds),
                  },
                });
                toast.success(template ? "Template updated" : "Template created");
                setOpen(false);
                onSaved();
              } catch (e: any) {
                toast.error(e?.message ?? "Failed");
              } finally { setBusy(false); }
            }}
          >
            {busy ? "Saving…" : "Save template"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
