import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function ForgotPassword({ initialEmail = "", onBack }: { initialEmail?: string; onBack?: () => void }) {
  const [email, setEmail] = useState(initialEmail);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function sendLink(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { error: sendError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (sendError) throw sendError;
      setSent(true);
    } catch {
      setError("We couldn’t send the reset email. Please try again later.");
    } finally { setBusy(false); }
  }

  return <div className="space-y-5">
    {sent ? <div className="space-y-4" role="status">
      <p className="font-medium">Check your email</p>
      <p className="text-sm text-muted-foreground">If an account exists for {email.trim()}, we’ve sent a secure password reset link. Check your spam folder too.</p>
      <p className="text-sm text-muted-foreground">Open the link to choose a new password. Only the most recent link can be used.</p>
      <Button variant="outline" className="w-full" onClick={() => { setSent(false); setError(""); }}>Try another email or request a new link</Button>
    </div> : <form onSubmit={sendLink} className="space-y-4">
      <p className="text-sm text-muted-foreground">Enter your account email and we’ll send a secure link to reset your password.</p>
      <div className="space-y-2">
        <Label htmlFor="recovery-email">Email</Label>
        <Input id="recovery-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required disabled={busy} />
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button className="w-full" type="submit" disabled={busy}>{busy ? "Sending…" : "Send reset link"}</Button>
    </form>}
    {onBack ? <Button variant="ghost" className="w-full" onClick={onBack} disabled={busy}>Back to sign in</Button>
      : <Link to="/auth" className="block text-center text-sm font-medium underline">Back to sign in</Link>}
  </div>;
}