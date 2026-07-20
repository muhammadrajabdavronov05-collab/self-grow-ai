import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { toast } from "sonner";
import { promoteToAdmin } from "@/lib/admin.functions";
import { useServerFn } from "@tanstack/react-start";

export const Route = createFileRoute("/auth")({
  head: () => ({ meta: [{ title: "Sign in — Insight" }] }),
  component: AuthPage,
});

async function routeByRole(userId: string, navigate: ReturnType<typeof useNavigate>) {
  const { data } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "admin")
    .maybeSingle();
  navigate({ to: data ? "/admin" : "/dashboard", replace: true });
}

function AuthPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [adminCode, setAdminCode] = useState("");
  const [busy, setBusy] = useState(false);
  const promote = useServerFn(promoteToAdmin);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) routeByRole(data.session.user.id, navigate);
    });
  }, [navigate]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === "signup") {
        const wantsAdmin = adminCode.trim().length > 0;
        if (wantsAdmin && adminCode !== "Hello") {
          throw new Error("Invalid administrator code.");
        }
        const { data, error } = await supabase.auth.signUp({
          email, password,
          options: { emailRedirectTo: window.location.origin, data: { full_name: fullName || email } },
        });
        if (error) throw error;

        let session = data.session;
        if (!session) {
          const { data: signIn, error: signInErr } = await supabase.auth.signInWithPassword({ email, password });
          if (signInErr) {
            toast.success("Account created successfully. Please sign in.");
            setMode("signin"); setPassword(""); setAdminCode(""); return;
          }
          session = signIn.session;
        }
        if (wantsAdmin && session) {
          try {
            await promote({ data: { code: adminCode } });
            toast.success("Admin access granted.");
          } catch (err: any) {
            toast.error(err?.message ?? "Invalid administrator code.");
          }
        }
        toast.success("Account created successfully.");
        if (session) await routeByRole(session.user.id, navigate);
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        toast.success("Signed in.");
        if (data.session) await routeByRole(data.session.user.id, navigate);
      }
    } catch (err: any) {
      toast.error(err?.message ?? "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-1">
          <Link to="/" className="mb-4 flex items-center gap-2">
            <div className="h-6 w-6 rounded-md bg-primary" />
            <span className="font-semibold">Insight</span>
          </Link>
          <CardTitle>{mode === "signin" ? "Welcome back" : "Create your account"}</CardTitle>
          <CardDescription>
            {mode === "signin"
              ? "Administrators and account holders sign in here."
              : "Create an account to build and share anonymous questionnaires."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "signup" && (
              <div className="space-y-2">
                <Label htmlFor="fullName">Full name</Label>
                <Input id="fullName" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <Input id="password" type="password" value={password} minLength={6} onChange={(e) => setPassword(e.target.value)} required />
            </div>
            {mode === "signup" && (
              <div className="space-y-2">
                <Label htmlFor="adminCode">Administrator code <span className="text-muted-foreground">(optional)</span></Label>
                <Input id="adminCode" value={adminCode} onChange={(e) => setAdminCode(e.target.value)} placeholder="Leave blank for a regular account" />
              </div>
            )}
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}
            </Button>
          </form>
          <div className="mt-6 text-center text-sm text-muted-foreground">
            {mode === "signin" ? (
              <>Don't have an account?{" "}
                <button className="font-medium text-foreground underline-offset-4 hover:underline" onClick={() => setMode("signup")}>Sign up</button>
              </>
            ) : (
              <>Already have an account?{" "}
                <button className="font-medium text-foreground underline-offset-4 hover:underline" onClick={() => setMode("signin")}>Sign in</button>
              </>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
