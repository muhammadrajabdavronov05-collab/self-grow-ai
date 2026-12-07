import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { changeAccountPassword } from "@/lib/password-security";
import { ForgotPassword } from "@/components/forgot-password";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";

export const Route = createFileRoute("/_authenticated/profile")({
  head: () => ({ meta: [
    { title: "Profile & security — Insight" },
    { name: "description", content: "View your Insight account and securely change your password." },
    { property: "og:title", content: "Profile & security — Insight" },
    { property: "og:description", content: "View your Insight account and securely change your password." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: ProfilePage,
});

function ProfilePage() {
  const { user } = Route.useRouteContext();
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [forgot, setForgot] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError(""); setSuccess(false);
    try {
      await changeAccountPassword(supabase.auth, current, password, confirmation);
      setCurrent(""); setPassword(""); setConfirmation(""); setSuccess(true);
    } catch (err) { setError(err instanceof Error ? err.message : "Couldn’t change your password. Please try again."); }
    finally { setBusy(false); }
  }

  return <div className="mx-auto max-w-xl space-y-6">
    <div><h1 className="text-2xl font-semibold tracking-tight">Profile & security</h1><p className="mt-1 text-sm text-muted-foreground">Manage your account and password.</p></div>
    <Card><CardHeader><CardTitle>Account</CardTitle></CardHeader><CardContent><p className="text-sm text-muted-foreground">Email</p><p className="mt-1 break-all font-medium">{user.email}</p></CardContent></Card>
    <Card>
      <CardHeader><CardTitle>{forgot ? "Forgot your password?" : "Change password"}</CardTitle><CardDescription>{forgot ? "Recover your account by email." : "Enter your current password to choose a new one."}</CardDescription></CardHeader>
      <CardContent>
        {forgot ? <ForgotPassword initialEmail={user.email ?? ""} onBack={() => setForgot(false)} /> : <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2"><Label htmlFor="current-password">Current password</Label><Input id="current-password" type="password" autoComplete="current-password" required disabled={busy} value={current} onChange={(e) => setCurrent(e.target.value)} /></div>
          <div className="space-y-2"><Label htmlFor="profile-new-password">New password</Label><Input id="profile-new-password" type="password" autoComplete="new-password" minLength={6} required disabled={busy} value={password} onChange={(e) => setPassword(e.target.value)} /></div>
          <div className="space-y-2"><Label htmlFor="profile-confirm-password">Confirm new password</Label><Input id="profile-confirm-password" type="password" autoComplete="new-password" minLength={6} required disabled={busy} value={confirmation} onChange={(e) => setConfirmation(e.target.value)} /></div>
          <p className="text-xs text-muted-foreground">Use at least 6 characters. A longer, unique password is safer.</p>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {success && <p role="status" className="text-sm font-medium">Your password has been changed.</p>}
          <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Change password"}</Button>
          <Button type="button" variant="ghost" disabled={busy} onClick={() => setForgot(true)}>Forgot current password?</Button>
        </form>}
      </CardContent>
    </Card>
  </div>;
}