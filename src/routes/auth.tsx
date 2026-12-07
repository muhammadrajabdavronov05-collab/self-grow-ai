import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { toast } from "sonner";
import { getMyRole } from "@/lib/admin.functions";
import { useServerFn } from "@tanstack/react-start";
import { ForgotPassword } from "@/components/forgot-password";

export const Route = createFileRoute("/auth")({
  head: () => ({ meta: [
    { title: "Sign in — Insight" },
    { name: "description", content: "Sign in or create an Insight account to manage behavioral assessments." },
    { property: "og:title", content: "Sign in — Insight" },
    { property: "og:description", content: "Sign in or create an Insight account to manage behavioral assessments." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: AuthPage,
});

async function routeByRole(
  getRole: () => Promise<{ role: "admin" | "user" }>,
  navigate: ReturnType<typeof useNavigate>,
) {
  const { role } = await getRole();
  navigate({ to: role === "admin" ? "/admin" : "/dashboard", replace: true });
}

function AuthPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"signin" | "signup" | "forgot">("signin");
  const [ready, setReady] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [busy, setBusy] = useState(false);
  const getRole = useServerFn(getMyRole);

  useEffect(() => {
    setReady(true);
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) routeByRole(getRole, navigate);
    });
  }, [getRole, navigate]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      toast.error("Please enter your email and password.");
      return;
    }
    if (mode === "signup" && password.length < 6) {
      toast.error("Password must be at least 6 characters.");
      return;
    }
    setBusy(true);
    try {
      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email: trimmedEmail, password,
          options: { emailRedirectTo: window.location.origin, data: { full_name: fullName.trim() || trimmedEmail } },
        });
        if (error) throw error;

        let session = data.session;
        if (!session) {
          const { data: signIn, error: signInErr } = await supabase.auth.signInWithPassword({ email: trimmedEmail, password });
          if (signInErr) {
            toast.success("Account created successfully. Please sign in.");
            setMode("signin"); setPassword(""); return;
          }
          session = signIn.session;
        }
        toast.success("Account created successfully.");
        if (session) await routeByRole(getRole, navigate);
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({ email: trimmedEmail, password });
        if (error) {
          throw new Error("Incorrect email or password.");
        }
        if (!data.session) {
          throw new Error("Incorrect email or password.");
        }
        toast.success("Signed in.");
        await routeByRole(getRole, navigate);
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
          <CardTitle>{mode === "forgot" ? "Forgot your password?" : mode === "signin" ? "Welcome back" : "Create your account"}</CardTitle>
          <CardDescription>
            {mode === "forgot" ? "Recover access to your Insight account." : mode === "signin"
              ? "Administrators and account holders sign in here."
              : "Create an account to build and share anonymous questionnaires."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {mode === "forgot" ? <ForgotPassword initialEmail={email} onBack={() => setMode("signin")} /> : <>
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
            {mode === "signin" && <button type="button" className="text-sm font-medium underline-offset-4 hover:underline" disabled={busy || !ready} onClick={() => { setPassword(""); setMode("forgot"); }}>Forgot password?</button>}
            <Button type="submit" className="w-full" disabled={busy || !ready}>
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
          </>}
        </CardContent>
      </Card>
    </div>
  );
}
