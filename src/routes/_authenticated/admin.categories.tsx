import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { listQuestions, upsertCategory, deleteCategory, categoryUsage } from "@/lib/admin.functions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger, DialogDescription,
} from "@/components/ui/dialog";
import { useState } from "react";
import { toast } from "sonner";
import { Pencil, Trash2 } from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/categories")({
  head: () => ({
    meta: [
      { title: "Question Categories — Insight Admin" },
      { name: "description", content: "Create, rename and safely delete question categories used across the assessment question bank." },
      { property: "og:title", content: "Question Categories — Insight Admin" },
      { property: "og:description", content: "Organise the assessment question bank into categories." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CategoriesAdmin,
});

function CategoriesAdmin() {
  const qc = useQueryClient();
  const fetchList = useServerFn(listQuestions);
  const fetchUsage = useServerFn(categoryUsage);
  const saveCat = useServerFn(upsertCategory);

  const { data } = useQuery({ queryKey: ["admin-questions"], queryFn: () => fetchList() });
  const { data: usage } = useQuery({ queryKey: ["admin-category-usage"], queryFn: () => fetchUsage() });

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");

  const categories = data?.categories ?? [];
  const counts = usage?.counts ?? {};

  function invalidate() {
    qc.invalidateQueries({ queryKey: ["admin-questions"] });
    qc.invalidateQueries({ queryKey: ["admin-category-usage"] });
    qc.invalidateQueries({ queryKey: ["admin-packs"] });
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      await saveCat({ data: { name: name.trim(), description: description.trim() || undefined } });
      setName(""); setDescription("");
      invalidate();
      toast.success("Category added");
    } catch (e: any) {
      toast.error(e?.message ?? "Failed");
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader><CardTitle className="text-base">New category</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={handleAdd} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Name</Label>
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Emotional intelligence" />
              </div>
              <div className="space-y-2">
                <Label>Description (optional)</Label>
                <Input value={description} onChange={(e) => setDescription(e.target.value)} />
              </div>
            </div>
            <Button type="submit" disabled={!name.trim()}>Add category</Button>
          </form>
        </CardContent>
      </Card>

      <div className="space-y-2">
        <h2 className="text-lg font-medium">Categories ({categories.length})</h2>
        {categories.map((c: any) => (
          <Card key={c.id}>
            <CardContent className="flex items-start justify-between gap-4 py-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="font-medium">{c.name}</p>
                  <Badge variant="secondary">{counts[c.id] ?? 0} questions</Badge>
                </div>
                {c.description && <p className="mt-1 text-sm text-muted-foreground">{c.description}</p>}
              </div>
              <div className="flex gap-1">
                <EditCategoryDialog category={c} onSaved={invalidate} />
                <DeleteCategoryDialog
                  category={c}
                  count={counts[c.id] ?? 0}
                  categories={categories}
                  onDone={invalidate}
                />
              </div>
            </CardContent>
          </Card>
        ))}
        {categories.length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">No categories yet.</p>
        )}
      </div>
    </div>
  );
}

function EditCategoryDialog({ category, onSaved }: { category: any; onSaved: () => void }) {
  const save = useServerFn(upsertCategory);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(category.name);
  const [description, setDescription] = useState(category.description ?? "");
  const [busy, setBusy] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon"><Pencil className="h-4 w-4" /></Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Rename category</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-2">
            <Label>Name</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Description</Label>
            <Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          <Button
            disabled={busy || !name.trim()}
            onClick={async () => {
              setBusy(true);
              try {
                await save({ data: { id: category.id, name: name.trim(), description, sort_order: category.sort_order } });
                toast.success("Updated");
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

function DeleteCategoryDialog({ category, count, categories, onDone }: {
  category: any; count: number; categories: any[]; onDone: () => void;
}) {
  const del = useServerFn(deleteCategory);
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<string>("__none__");
  const [busy, setBusy] = useState(false);
  const others = categories.filter((c) => c.id !== category.id);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon"><Trash2 className="h-4 w-4" /></Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete “{category.name}”?</DialogTitle>
          <DialogDescription>
            {count > 0
              ? `This category contains ${count} question(s). Questions are never deleted — choose where to move them.`
              : "This category is empty and can be deleted safely."}
          </DialogDescription>
        </DialogHeader>
        {count > 0 && (
          <div className="space-y-2">
            <Label>Move questions to</Label>
            <Select value={target} onValueChange={setTarget}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">No category (uncategorised)</SelectItem>
                {others.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          <Button
            variant="destructive"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await del({
                  data: {
                    id: category.id,
                    moveToCategoryId: count > 0 ? (target === "__none__" ? null : target) : null,
                  },
                });
                toast.success("Category deleted");
                setOpen(false);
                onDone();
              } catch (e: any) {
                toast.error(e?.message ?? "Failed");
              } finally { setBusy(false); }
            }}
          >
            {busy ? "Deleting…" : "Delete category"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
