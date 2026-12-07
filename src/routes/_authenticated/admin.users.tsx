import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { listAllUsers, deleteUser } from "@/lib/admin.functions";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export const Route = createFileRoute("/_authenticated/admin/users")({
  head: () => ({ meta: [
    { title: "User Management — Insight Admin" },
    { name: "description", content: "Manage registered Insight users and their assessment activity." },
    { property: "og:title", content: "User Management — Insight Admin" },
    { property: "og:description", content: "Manage registered Insight users and their assessment activity." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: UsersAdmin,
});

type FilterKey = "all" | "active" | "inactive" | "never" | "recent";
type SortKey = "created" | "last_login" | "name";

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: "all", label: "All" },
  { key: "active", label: "Active" },
  { key: "inactive", label: "Inactive" },
  { key: "never", label: "Never logged in" },
  { key: "recent", label: "Recently registered" },
];

const SORTS: { key: SortKey; label: string }[] = [
  { key: "created", label: "Registration date" },
  { key: "last_login", label: "Last login" },
  { key: "name", label: "Name" },
];

function fmt(value: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString();
}

function UsersAdmin() {
  const fetchList = useServerFn(listAllUsers);
  const removeUser = useServerFn(deleteUser);
  const qc = useQueryClient();
  const [filter, setFilter] = useState<FilterKey>("all");
  const [sort, setSort] = useState<SortKey>("created");
  const [search, setSearch] = useState("");
  const [pending, setPending] = useState<any | null>(null);

  const { data } = useQuery({ queryKey: ["admin-users"], queryFn: () => fetchList() });

  const del = useMutation({
    mutationFn: (userId: string) => removeUser({ data: { userId } }),
    onSuccess: () => {
      toast.success("User deleted.");
      setPending(null);
      qc.invalidateQueries({ queryKey: ["admin-users"] });
    },
    onError: (e: any) => toast.error(e?.message ?? "Could not delete user."),
  });

  const rows = useMemo(() => {
    const week = Date.now() - 7 * 24 * 60 * 60 * 1000;
    let list = (data?.users ?? []) as any[];
    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (u) =>
          (u.email ?? "").toLowerCase().includes(q) ||
          (u.full_name ?? "").toLowerCase().includes(q),
      );
    }
    if (filter === "active") list = list.filter((u) => u.status === "active");
    if (filter === "inactive") list = list.filter((u) => u.status === "inactive" && u.last_sign_in_at);
    if (filter === "never") list = list.filter((u) => !u.last_sign_in_at);
    if (filter === "recent")
      list = list.filter((u) => new Date(u.created_at).getTime() >= week);
    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sort === "name") return (a.full_name ?? "").localeCompare(b.full_name ?? "");
      if (sort === "last_login")
        return (
          new Date(b.last_sign_in_at ?? 0).getTime() - new Date(a.last_sign_in_at ?? 0).getTime()
        );
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
    return sorted;
  }, [data, filter, sort, search]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-medium">Users ({rows.length})</h2>
        <Input
          className="w-64"
          placeholder="Search name or email"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <Button
            key={f.key}
            size="sm"
            variant={filter === f.key ? "default" : "outline"}
            onClick={() => setFilter(f.key)}
          >
            {f.label}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">Sort by</span>
        {SORTS.map((s) => (
          <Button
            key={s.key}
            size="sm"
            variant={sort === s.key ? "secondary" : "ghost"}
            onClick={() => setSort(s.key)}
          >
            {s.label}
          </Button>
        ))}
      </div>

      <div className="space-y-2">
        {rows.map((u) => (
          <Card key={u.id}>
            <CardContent className="flex flex-wrap items-start justify-between gap-4 py-4">
              <div className="min-w-52 space-y-1">
                <div className="flex items-center gap-2">
                  <p className="font-medium">{u.full_name ?? "(no name)"}</p>
                  {u.is_admin ? <Badge>Admin</Badge> : null}
                  <Badge variant={u.status === "active" ? "secondary" : "outline"}>
                    {u.last_sign_in_at ? u.status : "never logged in"}
                  </Badge>
                </div>
                <p className="text-sm text-muted-foreground">{u.email}</p>
              </div>
              <div className="grid gap-1 text-xs text-muted-foreground sm:grid-cols-2">
                <span>Registered: {fmt(u.created_at)}</span>
                <span>Last login: {fmt(u.last_sign_in_at)}</span>
                <span>Questionnaires: {u.questionnaire_count}</span>
                <span>AI reports: {u.report_count}</span>
              </div>
              <div>
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={u.is_admin}
                  onClick={() => setPending(u)}
                >
                  Delete
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
        {rows.length === 0 && (
          <p className="text-sm text-muted-foreground">No users match these filters.</p>
        )}
      </div>

      <AlertDialog open={!!pending} onOpenChange={(o) => !o && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {pending?.full_name ?? pending?.email}?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes the account and all associated data — questionnaires,
              responses and AI reports. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={del.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (pending) del.mutate(pending.id);
              }}
            >
              {del.isPending ? "Deleting…" : "Delete permanently"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}