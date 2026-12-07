import { createFileRoute, Outlet, Link, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { getMyRole } from "@/lib/admin.functions";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({ meta: [
    { title: "Administration — Insight" },
    { name: "description", content: "Manage behavioral assessment questions, templates, questionnaires, and users." },
    { property: "og:title", content: "Administration — Insight" },
    { property: "og:description", content: "Manage behavioral assessment questions, templates, questionnaires, and users." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/auth" });
    const { role } = await getMyRole();
    if (role !== "admin") throw redirect({ to: "/dashboard" });
  },
  component: AdminLayout,
});

function AdminLayout() {
  const tabs = [
    { to: "/admin", label: "Overview" },
    { to: "/admin/categories", label: "Categories" },
    { to: "/admin/questions", label: "Questions" },
    { to: "/admin/packs", label: "Question Packs" },
    { to: "/admin/templates", label: "Question Templates" },
    { to: "/admin/public-templates", label: "Public Templates" },
    { to: "/admin/questionnaires", label: "Questionnaires" },
    { to: "/admin/users", label: "Users" },
    { to: "/admin/developer", label: "Developer Tools" },
  ];
  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Admin</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Build questions, publish questionnaires, share the anonymous link, and view aggregate AI reports.
        </p>
      </div>
      <nav className="mb-6 flex flex-wrap gap-1 border-b border-border">
        {tabs.map((t) => (
          <Link
            key={t.to}
            to={t.to as any}
            activeOptions={{ exact: true }}
            className="border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground hover:text-foreground [&.active]:border-primary [&.active]:text-foreground"
          >
            {t.label}
          </Link>
        ))}
      </nav>
      <Outlet />
    </div>
  );
}
