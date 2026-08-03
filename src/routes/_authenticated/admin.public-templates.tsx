import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { Pencil, Trash2 } from "lucide-react";
import {
  listPublicTemplates,
  upsertPublicTemplate,
  deletePublicTemplate,
  setPublicTemplateEnabled,
} from "@/lib/admin.functions";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger, DialogDescription,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/_authenticated/admin/public-templates")({
  head: () => ({
    meta: [
      { title: "Public Questionnaire Templates — Insight Admin" },
      { name: "description", content: "Publish self-service questionnaire templates that any signed-in user can launch on their own, built from your question templates." },
      { property: "og:title", content: "Public Questionnaire Templates — Insight Admin" },
      { property: "og:description", content: "Publish self-service questionnaire templates for users to launch instantly." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PublicTemplatesAdmin,
});

function PublicTemplatesAdmin() {
  const qc = useQueryClient();
  const fetchAll = useServerFn(listPublicTemplates);
  const toggle = useServerFn(setPublicTemplateEnabled);
  const del = useServerFn(deletePublicTemplate);
  const { data } = useQuery({ queryKey: ["admin-public-templates"], queryFn: () => fetchAll() });

  const items = data?.publicTemplates ?? [];
  const questionTemplates = data?.questionTemplates ?? [];
  const invalidate = () => qc.invalidateQueries({ queryKey: ["admin-public-templates"] });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-medium">Public Questionnaire Templates ({items.length})</h2>
          <p className="text-sm text-muted-foreground">
            Enabled templates appear in every user's “Start new questionnaire” catalogue — no admin action needed to launch them.
          </p>
        </div>
        <PublicTemplateDialog questionTemplates={questionTemplates} onSaved={invalidate} />
      </div>

      <div className="space-y-3">
        {items.map((t: any) => (
          <Card key={t.id}>
            <CardContent className="space-y-3 py-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{t.title}</p>
                    <Badge variant={t.enabled ? "default" : "secondary"}>
                      {t.enabled ? "Enabled" : "Disabled"}
                    </Badge>
                    <Badge variant="secondary">{t.question_count} questions</Badge>
                    <span className="text-xs text-muted-foreground">
                      recommended {t.recommended_respondents} respondents
                    </span>
                    <Badge variant="outline">min {t.min_required_responses ?? 0} responses for report</Badge>
                  </div>
                  {t.description && (
                    <p className="mt-1 text-sm text-muted-foreground">{t.description}</p>
                  )}
                  <div className="mt-2 flex flex-wrap gap-1">
                    {(t.question_template_names ?? []).map((n: string) => (
                      <Badge key={n} variant="outline">{n}</Badge>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    checked={t.enabled}
                    onCheckedChange={async (v) => {
                      try {
                        await toggle({ data: { id: t.id, enabled: Boolean(v) } });
                        invalidate();
                      } catch (e: any) { toast.error(e?.message ?? "Failed"); }
                    }}
                  />
                  <PublicTemplateDialog
                    template={t}
                    questionTemplates={questionTemplates}
                    onSaved={invalidate}
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={async () => {
                      if (!confirm(`Delete public template “${t.title}”? Questionnaires already started stay untouched.`)) return;
                      try {
                        await del({ data: { id: t.id } });
                        toast.success("Deleted");
                        invalidate();
                      } catch (e: any) { toast.error(e?.message ?? "Failed"); }
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
        {items.length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No public templates yet. Create one from your question templates to enable self-service.
          </p>
        )}
      </div>
    </div>
  );
}

function PublicTemplateDialog({ template, questionTemplates, onSaved }: {
  template?: any; questionTemplates: any[]; onSaved: () => void;
}) {
  const save = useServerFn(upsertPublicTemplate);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(template?.title ?? "");
  const [description, setDescription] = useState(template?.description ?? "");
  const [recommended, setRecommended] = useState(String(template?.recommended_respondents ?? 10));
  const [minRequired, setMinRequired] = useState(String(template?.min_required_responses ?? 10));
  const [enabled, setEnabled] = useState<boolean>(template?.enabled ?? true);
  const [ids, setIds] = useState<Set<string>>(new Set(template?.question_template_ids ?? []));
  const [busy, setBusy] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {template ? (
          <Button variant="ghost" size="icon"><Pencil className="h-4 w-4" /></Button>
        ) : (
          <Button>New public template</Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{template ? "Edit public template" : "New public template"}</DialogTitle>
          <DialogDescription>
            Built from one or more question templates. Users launch it themselves and get an anonymous survey link instantly.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Title</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. 360° Leadership Feedback" />
          </div>
          <div className="space-y-2">
            <Label>Description</Label>
            <Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What this assessment measures and who should answer it." />
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label>Recommended respondents</Label>
              <Input type="number" min={1} value={recommended} onChange={(e) => setRecommended(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Minimum required responses</Label>
              <Input type="number" min={0} value={minRequired} onChange={(e) => setMinRequired(e.target.value)} />
              <p className="text-xs text-muted-foreground">
                The AI report stays locked until this many completed anonymous responses are collected.
              </p>
            </div>
            <div className="flex items-end gap-2">
              <Switch checked={enabled} onCheckedChange={(v) => setEnabled(Boolean(v))} />
              <span className="text-sm text-muted-foreground">Visible to users</span>
            </div>
          </div>
          <div className="space-y-2">
            <Label>Question templates ({ids.size} selected)</Label>
            <div className="max-h-56 space-y-1 overflow-y-auto rounded-md border border-border p-2">
              {questionTemplates.map((t: any) => (
                <label key={t.id} className="flex items-center gap-2 rounded p-2 hover:bg-accent">
                  <Checkbox
                    checked={ids.has(t.id)}
                    onCheckedChange={(v) => {
                      const next = new Set(ids);
                      if (v) next.add(t.id); else next.delete(t.id);
                      setIds(next);
                    }}
                  />
                  <span className="text-sm">{t.name}</span>
                </label>
              ))}
              {questionTemplates.length === 0 && (
                <p className="py-4 text-center text-xs text-muted-foreground">
                  No question templates yet — create them on the Question Templates page first.
                </p>
              )}
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          <Button
            disabled={busy || !title.trim() || ids.size === 0}
            onClick={async () => {
              setBusy(true);
              try {
                await save({
                  data: {
                    id: template?.id,
                    title,
                    description,
                    recommendedRespondents: Number(recommended) || 10,
                    minRequiredResponses: Math.max(0, Number(minRequired) || 0),
                    enabled,
                    questionTemplateIds: Array.from(ids),
                  },
                });
                toast.success(template ? "Public template updated" : "Public template created");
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
