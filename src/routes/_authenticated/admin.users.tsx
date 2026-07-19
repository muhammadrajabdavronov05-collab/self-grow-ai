import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { listAllUsers } from "@/lib/admin.functions";
import { Card, CardContent } from "@/components/ui/card";

export const Route = createFileRoute("/_authenticated/admin/users")({
  component: UsersAdmin,
});

function UsersAdmin() {
  const fetchList = useServerFn(listAllUsers);
  const { data } = useQuery({ queryKey: ["admin-users"], queryFn: () => fetchList() });
  return (
    <div className="space-y-2">
      <h2 className="text-lg font-medium">Users ({data?.users?.length ?? 0})</h2>
      {(data?.users ?? []).map((u: any) => (
        <Card key={u.id}>
          <CardContent className="flex items-center justify-between py-4">
            <div>
              <p className="font-medium">{u.full_name ?? "(no name)"}</p>
              <p className="text-sm text-muted-foreground">{u.email}</p>
            </div>
            <p className="text-xs text-muted-foreground">
              joined {new Date(u.created_at).toLocaleDateString()}
            </p>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}