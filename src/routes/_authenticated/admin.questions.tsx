import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { listQuestions, upsertQuestion, deleteQuestion, listPacks, setQuestionsPack } from "@/lib/admin.functions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Trash2, Pencil, FolderInput } from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/questions")({
  head: () => ({
    meta: [
      { title: "Question Bank — Insight Admin" },
      { name: "description", content: "Create and edit assessment questions. Ungrouped questions appear here until you file them into a question pack." },
      { property: "og:title", content: "Question Bank — Insight Admin" },
      { property: "og:description", content: "Create and edit assessment questions in the Insight question bank." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: QuestionsAdmin,
});

const QUESTION_TYPES = [
  { value: "multiple_choice", label: "Multiple choice" },
  { value: "likert", label: "Likert scale (1–5)" },
  { value: "yes_no", label: "Yes / No" },
  { value: "short_text", label: "Short text" },
  { value: "long_text", label: "Long text" },
  { value: "scenario", label: "Scenario (choose answer)" },
  { value: "behavioral", label: "Behavioral (long text)" },
  { value: "reflection", label: "Reflection (long text)" },
];

function QuestionsAdmin() {
  const qc = useQueryClient();
  const fetchList = useServerFn(listQuestions);
  const save = useServerFn(upsertQuestion);
  const del = useServerFn(deleteQuestion);
  const fetchPacks = useServerFn(listPacks);
  const assignPack = useServerFn(setQuestionsPack);

  const { data } = useQuery({ queryKey: ["admin-questions"], queryFn: () => fetchList() });
  const { data: packData } = useQuery({ queryKey: ["admin-packs"], queryFn: () => fetchPacks() });

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("__all__");
  const [typeFilter, setTypeFilter] = useState("__all__");

  const packs = packData?.packs ?? [];

  function invalidate() {
    qc.invalidateQueries({ queryKey: ["admin-questions"] });
    qc.invalidateQueries({ queryKey: ["admin-packs"] });
    qc.invalidateQueries({ queryKey: ["admin-templates"] });
    qc.invalidateQueries({ queryKey: ["admin-category-usage"] });
  }

  const allQuestions = data?.questions ?? [];
  // The main Questions page only shows questions that are not filed into a pack.
  const ungrouped = useMemo(() => allQuestions.filter((q: any) => !q.pack_id), [allQuestions]);
  const types = useMemo(() => Array.from(new Set(allQuestions.map((q: any) => q.type))), [allQuestions]);
  const visible = useMemo(() => {
    const s = search.trim().toLowerCase();
    return ungrouped.filter((q: any) => {
      if (s && !q.prompt.toLowerCase().includes(s)) return false;
      if (categoryFilter !== "__all__" && q.category_id !== categoryFilter) return false;
      if (typeFilter !== "__all__" && q.type !== typeFilter) return false;
      return true;
    });
  }, [ungrouped, search, categoryFilter, typeFilter]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-medium">Ungrouped questions ({ungrouped.length})</h2>
          <p className="text-sm text-muted-foreground">
            {allQuestions.length - ungrouped.length} question(s) live inside packs — manage those on the Question Packs page.
          </p>
        </div>
        <QuestionDialog categories={data?.categories ?? []} onSaved={invalidate} />
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">Search &amp; filter</CardTitle></CardHeader>
        <CardContent className="grid gap-2 sm:grid-cols-3">
          <Input placeholder="Search prompts…" value={search} onChange={(e) => setSearch(e.target.value)} />
          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger><SelectValue placeholder="All categories" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">All categories</SelectItem>
              {(data?.categories ?? []).map((c: any) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={typeFilter} onValueChange={setTypeFilter}>
            <SelectTrigger><SelectValue placeholder="All types" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">All types</SelectItem>
              {types.map((t: any) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      <div className="space-y-2">
        {visible.map((q: any) => (
          <Card key={q.id}>
            <CardContent className="flex items-start justify-between gap-4 py-4">
              <div className="flex-1">
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <Badge variant="outline">{q.type}</Badge>
                  {q.question_categories?.name && <Badge variant="secondary">{q.question_categories.name}</Badge>}
                  {!q.enabled && <Badge variant="destructive">disabled</Badge>}
                </div>
                <p className="text-sm">{q.prompt}</p>
                {(q.type === "multiple_choice" || q.type === "scenario") && q.options?.choices && (
                  <ul className="mt-2 list-disc pl-5 text-xs text-muted-foreground">
                    {q.options.choices.map((c: string, i: number) => <li key={i}>{c}</li>)}
                  </ul>
                )}
              </div>
              <div className="flex gap-1">
                {packs.length > 0 && (
                  <Select
                    value="__none__"
                    onValueChange={async (packId) => {
                      if (packId === "__none__") return;
                      try {
                        await assignPack({ data: { packId, questionIds: [q.id] } });
                        toast.success("Moved into pack");
                        invalidate();
                      } catch (e: any) {
                        toast.error(e?.message ?? "Failed");
                      }
                    }}
                  >
                    <SelectTrigger className="h-9 w-9 justify-center p-0" aria-label="Move to pack">
                      <FolderInput className="h-4 w-4" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Move to pack…</SelectItem>
                      {packs.map((p: any) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                )}
                <QuestionDialog
                  question={q}
                  categories={data?.categories ?? []}
                  onSaved={invalidate}
                />
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={async () => {
                    if (!confirm("Delete this question?")) return;
                    try {
                      await del({ data: { id: q.id } });
                      invalidate();
                    } catch (e: any) {
                      toast.error(e?.message ?? "Failed");
                    }
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
        {visible.length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {ungrouped.length === 0
              ? "No ungrouped questions. Add a question, or manage existing ones inside Question Packs."
              : "No questions match your search."}
          </p>
        )}
      </div>
    </div>
  );
}

function QuestionDialog({ question, categories, onSaved }: { question?: any; categories: any[]; onSaved: () => void }) {
  const save = useServerFn(upsertQuestion);
  const [open, setOpen] = useState(false);
  const [prompt, setPrompt] = useState(question?.prompt ?? "");
  const [type, setType] = useState<string>(question?.type ?? "likert");
  const [categoryId, setCategoryId] = useState<string>(question?.category_id ?? "__none__");
  const [sortOrder, setSortOrder] = useState<number>(question?.sort_order ?? 0);
  const [choicesText, setChoicesText] = useState<string>((question?.options?.choices ?? []).join("\n"));
  const [multi, setMulti] = useState<boolean>(Boolean(question?.options?.multi));
  const [busy, setBusy] = useState(false);

  async function handleSave() {
    setBusy(true);
    try {
      const options: any = {};
      if (type === "multiple_choice" || type === "scenario") {
        options.choices = choicesText.split("\n").map((s) => s.trim()).filter(Boolean);
        if (options.choices.length < 2) throw new Error("At least 2 choices required.");
        if (type === "scenario" && multi) options.multi = true;
      }
      if (type === "likert") {
        options.min = 1; options.max = 5;
        options.min_label = "Strongly disagree";
        options.max_label = "Strongly agree";
      }
      await save({
        data: {
          id: question?.id,
          prompt,
          type,
          category_id: categoryId === "__none__" ? null : categoryId,
          options,
          sort_order: sortOrder,
          enabled: true,
        },
      });
      toast.success(question ? "Updated" : "Question added");
      setOpen(false);
      onSaved();
    } catch (e: any) {
      toast.error(e?.message ?? "Failed to save");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {question ? (
          <Button variant="ghost" size="icon"><Pencil className="h-4 w-4" /></Button>
        ) : (
          <Button>Add question</Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{question ? "Edit question" : "Add question"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Prompt</Label>
            <Textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Type</Label>
              <Select value={type} onValueChange={setType}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {QUESTION_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Category</Label>
              <Select value={categoryId} onValueChange={setCategoryId}>
                <SelectTrigger><SelectValue placeholder="None" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">None</SelectItem>
                  {categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-2">
            <Label>Sort order</Label>
            <Input type="number" value={sortOrder} onChange={(e) => setSortOrder(Number(e.target.value))} />
          </div>
          {(type === "multiple_choice" || type === "scenario") && (
            <div className="space-y-2">
              <Label>{type === "scenario" ? "Answer options (one per line)" : "Choices (one per line)"}</Label>
              <Textarea rows={5} value={choicesText} onChange={(e) => setChoicesText(e.target.value)} />
              {type === "scenario" && (
                <label className="flex items-center gap-2 text-sm text-muted-foreground">
                  <input type="checkbox" checked={multi} onChange={(e) => setMulti(e.target.checked)} />
                  Allow multiple selections
                </label>
              )}
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          <Button onClick={handleSave} disabled={busy || !prompt.trim()}>{busy ? "Saving…" : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}