import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { listPacks, upsertPack, deletePack, setQuestionsPack } from "@/lib/admin.functions";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger, DialogDescription,
} from "@/components/ui/dialog";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Pencil, Trash2, Plus, Minus, ChevronDown, ChevronUp } from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/packs")({
  head: () => ({
    meta: [
      { title: "Question Packs — Insight Admin" },
      { name: "description", content: "Group assessment questions into reusable packs so the question bank stays organised and easy to browse." },
      { property: "og:title", content: "Question Packs — Insight Admin" },
      { property: "og:description", content: "Group assessment questions into reusable packs." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PacksAdmin,
});

function PacksAdmin() {
  const qc = useQueryClient();
  const fetchPacks = useServerFn(listPacks);
  const { data } = useQuery({ queryKey: ["admin-packs"], queryFn: () => fetchPacks() });

  const packs = data?.packs ?? [];
  const questions = data?.questions ?? [];
  const categories = data?.categories ?? [];

  function invalidate() {
    qc.invalidateQueries({ queryKey: ["admin-packs"] });
    qc.invalidateQueries({ queryKey: ["admin-questions"] });
    qc.invalidateQueries({ queryKey: ["admin-templates"] });
  }

  const ungrouped = questions.filter((q: any) => !q.pack_id);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-medium">Question Packs ({packs.length})</h2>
          <p className="text-sm text-muted-foreground">
            {ungrouped.length} question(s) are still ungrouped and show on the Questions page.
          </p>
        </div>
        <PackDialog onSaved={invalidate} />
      </div>

      <div className="space-y-3">
        {packs.map((p: any) => (
          <PackCard
            key={p.id}
            pack={p}
            questions={questions}
            categories={categories}
            onChanged={invalidate}
          />
        ))}
        {packs.length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No packs yet. Create your first pack to group questions.
          </p>
        )}
      </div>
    </div>
  );
}

function PackDialog({ pack, onSaved }: { pack?: any; onSaved: () => void }) {
  const save = useServerFn(upsertPack);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(pack?.name ?? "");
  const [description, setDescription] = useState(pack?.description ?? "");
  const [sortOrder, setSortOrder] = useState<number>(pack?.sort_order ?? 0);
  const [busy, setBusy] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {pack ? (
          <Button variant="ghost" size="icon"><Pencil className="h-4 w-4" /></Button>
        ) : (
          <Button>New pack</Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{pack ? "Rename pack" : "New question pack"}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-2">
            <Label>Name</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Leadership core 20" />
          </div>
          <div className="space-y-2">
            <Label>Description (optional)</Label>
            <Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Sort order</Label>
            <Input type="number" value={sortOrder} onChange={(e) => setSortOrder(Number(e.target.value))} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          <Button
            disabled={busy || !name.trim()}
            onClick={async () => {
              setBusy(true);
              try {
                await save({ data: { id: pack?.id, name, description, sort_order: sortOrder } });
                toast.success(pack ? "Pack updated" : "Pack created");
                setOpen(false);
                onSaved();
              } catch (e: any) {
                toast.error(e?.message ?? "Failed");
              } finally { setBusy(false); }
            }}
          >
            {busy ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PackCard({ pack, questions, categories, onChanged }: {
  pack: any; questions: any[]; categories: any[]; onChanged: () => void;
}) {
  const del = useServerFn(deletePack);
  const setPack = useServerFn(setQuestionsPack);
  const [expanded, setExpanded] = useState(false);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("__all__");
  const [typeFilter, setTypeFilter] = useState("__all__");

  const inPack = useMemo(() => questions.filter((q: any) => q.pack_id === pack.id), [questions, pack.id]);
  const types = useMemo(() => Array.from(new Set(questions.map((q: any) => q.type))), [questions]);

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return inPack.filter((q: any) => {
      if (s && !q.prompt.toLowerCase().includes(s)) return false;
      if (categoryFilter !== "__all__" && q.category_id !== categoryFilter) return false;
      if (typeFilter !== "__all__" && q.type !== typeFilter) return false;
      return true;
    });
  }, [inPack, search, categoryFilter, typeFilter]);

  return (
    <Card>
      <CardContent className="space-y-3 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="font-medium">{pack.name}</p>
              <Badge variant="secondary">{inPack.length} questions</Badge>
            </div>
            {pack.description && <p className="mt-1 text-sm text-muted-foreground">{pack.description}</p>}
          </div>
          <div className="flex flex-wrap gap-1">
            <AddQuestionsDialog pack={pack} questions={questions} categories={categories} onChanged={onChanged} />
            <PackDialog pack={pack} onSaved={onChanged} />
            <Button variant="ghost" size="icon" onClick={() => setExpanded((v) => !v)}>
              {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={async () => {
                if (!confirm(`Delete pack “${pack.name}”? Its ${inPack.length} question(s) stay in the bank and return to the ungrouped Questions list.`)) return;
                try {
                  await del({ data: { id: pack.id } });
                  toast.success("Pack deleted");
                  onChanged();
                } catch (e: any) {
                  toast.error(e?.message ?? "Failed");
                }
              }}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {expanded && (
          <div className="space-y-3 border-t border-border pt-3">
            <div className="grid gap-2 sm:grid-cols-3">
              <Input placeholder="Search in this pack…" value={search} onChange={(e) => setSearch(e.target.value)} />
              <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                <SelectTrigger><SelectValue placeholder="All categories" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">All categories</SelectItem>
                  {categories.map((c: any) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={typeFilter} onValueChange={setTypeFilter}>
                <SelectTrigger><SelectValue placeholder="All types" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">All types</SelectItem>
                  {types.map((t: any) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              {filtered.map((q: any) => (
                <div key={q.id} className="flex items-start justify-between gap-3 rounded-md border border-border px-3 py-2">
                  <p className="text-sm">
                    <span className="text-xs text-muted-foreground">[{q.type}]</span> {q.prompt}
                  </p>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      try {
                        await setPack({ data: { packId: null, questionIds: [q.id] } });
                        toast.success("Removed from pack");
                        onChanged();
                      } catch (e: any) {
                        toast.error(e?.message ?? "Failed");
                      }
                    }}
                  >
                    <Minus className="mr-1 h-3 w-3" /> Remove
                  </Button>
                </div>
              ))}
              {filtered.length === 0 && (
                <p className="py-4 text-center text-xs text-muted-foreground">No questions match.</p>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function AddQuestionsDialog({ pack, questions, categories, onChanged }: {
  pack: any; questions: any[]; categories: any[]; onChanged: () => void;
}) {
  const setPack = useServerFn(setQuestionsPack);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("__all__");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const available = useMemo(() => {
    const s = search.trim().toLowerCase();
    return questions.filter((q: any) => {
      if (q.pack_id) return false; // a question belongs to only one pack
      if (s && !q.prompt.toLowerCase().includes(s)) return false;
      if (categoryFilter !== "__all__" && q.category_id !== categoryFilter) return false;
      return true;
    });
  }, [questions, search, categoryFilter]);

  return (
    <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) setSelected(new Set()); }}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline"><Plus className="mr-1 h-3 w-3" /> Add questions</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[80vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add questions to “{pack.name}”</DialogTitle>
          <DialogDescription>Only ungrouped questions are listed — a question can belong to one pack at a time.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <Input placeholder="Search questions…" value={search} onChange={(e) => setSearch(e.target.value)} />
            <Select value={categoryFilter} onValueChange={setCategoryFilter}>
              <SelectTrigger><SelectValue placeholder="All categories" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">All categories</SelectItem>
                {categories.map((c: any) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="max-h-72 space-y-1 overflow-y-auto rounded-md border border-border p-2">
            {available.map((q: any) => (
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
            {available.length === 0 && (
              <p className="py-6 text-center text-xs text-muted-foreground">No ungrouped questions available.</p>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          <Button
            disabled={busy || selected.size === 0}
            onClick={async () => {
              setBusy(true);
              try {
                await setPack({ data: { packId: pack.id, questionIds: Array.from(selected) } });
                toast.success(`${selected.size} question(s) added`);
                setSelected(new Set());
                setOpen(false);
                onChanged();
              } catch (e: any) {
                toast.error(e?.message ?? "Failed");
              } finally { setBusy(false); }
            }}
          >
            {busy ? "Adding…" : `Add ${selected.size || ""}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
