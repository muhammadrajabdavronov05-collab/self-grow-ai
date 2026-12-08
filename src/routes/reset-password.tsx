import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, useSyncExternalStore } from "react";
import { supabase } from "@/integrations/supabase/client";
import { getPasswordRecoveryUser, subscribePasswordRecovery, isPasswordRecoveryUser, resetRecoveredPassword } from "@/lib/password-security";
import { ForgotPassword } from "@/components/forgot-password";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";

export const Route = createFileRoute("/reset-password")({
  head: () => ({ meta: [
    { title: "Reset password — Insight" },
    { name: "description", content: "Securely reset your Insight account password." },
    { property: "og:title", content: "Reset password — Insight" },
    { property: "og:description", content: "Securely reset your Insight account password." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
    { name: "robots", content: "noindex" },
  ] }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const [state, setState] = useState<"checking" | "ready" | "invalid" | "done">("checking");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const recoveryUserId = useSyncExternalStore(subscribePasswordRecovery, getPasswordRecoveryUser, () => null);

  useEffect(() => {
    if (state === "done") return;
    let active = true;
    // The SDK validates type=recovery hash tokens and emits PASSWORD_RECOVERY.
    // The root subscriber records that verified recovery, including after hash removal.
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const recoveryLink = hash.get("type") === "recovery";
    const linkError = hash.has("error") || hash.has("error_code");
    supabase.auth.getSession().then(async () => {
      const { data, error: userError } = await supabase.auth.getUser();
      if (!active) return;
      const verifiedRecovery = !!data.user && isPasswordRecoveryUser(data.user.id);
      setState(!linkError && !userError && verifiedRecovery ? "ready" : "invalid");
      if (recoveryLink && !verifiedRecovery) setError("Your reset link has expired or is invalid. Request a new link.");
    }).catch(() => { if (active) setState("invalid"); });
    return () => { active = false; };
  }, [recoveryUserId, state]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(""); setBusy(true);
    try {
      await resetRecoveredPassword(supabase.auth, password, confirmation);
      setPassword(""); setConfirmation("");
      setState("done");
      await supabase.auth.signOut({ scope: "local" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t reset your password. Please try again.");
    } finally { setBusy(false); }
  }

  return <div className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
    <Card className="w-full max-w-md">
      <CardHeader>
        <Link to="/" className="mb-4 font-semibold">Insight</Link>
        <CardTitle>{state === "done" ? "Password reset" : "Reset your password"}</CardTitle>
        <CardDescription>{state === "ready" ? "Choose a new password for your account." : state === "done" ? "Your password has been updated. Sign in with your new password." : "Recover access to your account securely."}</CardDescription>
      </CardHeader>
      <CardContent>
        {state === "checking" && <p role="status" className="text-sm text-muted-foreground">Checking your reset link…</p>}
        {state === "invalid" && <div className="space-y-4">
          <p role="alert" className="text-sm text-destructive">Your reset link is missing, invalid, or expired. Request a new one below.</p>
          <ForgotPassword />
        </div>}
        {state === "ready" && <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2"><Label htmlFor="new-password">New password</Label><Input id="new-password" type="password" autoComplete="new-password" minLength={6} required disabled={busy} value={password} onChange={(e) => setPassword(e.target.value)} /></div>
          <div className="space-y-2"><Label htmlFor="confirm-password">Confirm new password</Label><Input id="confirm-password" type="password" autoComplete="new-password" minLength={6} required disabled={busy} value={confirmation} onChange={(e) => setConfirmation(e.target.value)} /></div>
          <p className="text-xs text-muted-foreground">Use at least 6 characters. A longer, unique password is safer.</p>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" className="w-full" disabled={busy}>{busy ? "Saving…" : "Reset password"}</Button>
        </form>}
        {state === "done" && <Link to="/auth" className="block text-center font-medium underline">Sign in with new password</Link>}
      </CardContent>
    </Card>
  </div>;
}