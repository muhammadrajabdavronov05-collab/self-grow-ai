import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CreditCard, Save } from "lucide-react";
import { getPaymentSettings, updatePaymentSettings, adminListPayments } from "@/lib/payments.functions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/admin/payments")({
  head: () => ({
    meta: [
      { title: "Payment Settings — Insight Admin" },
      { name: "description", content: "Control Stripe checkout for AI reports: enable payments, set the report price, currency, discounts and free report allowance without touching code." },
      { property: "og:title", content: "Payment Settings — Insight Admin" },
      { property: "og:description", content: "Database-driven Stripe pricing and payment controls for AI reports." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PaymentsAdmin,
});

function PaymentsAdmin() {
  const qc = useQueryClient();
  const fetchSettings = useServerFn(getPaymentSettings);
  const save = useServerFn(updatePaymentSettings);
  const fetchPayments = useServerFn(adminListPayments);

  const { data } = useQuery({ queryKey: ["payment-settings"], queryFn: () => fetchSettings() });
  const { data: payData } = useQuery({ queryKey: ["admin-payments"], queryFn: () => fetchPayments() });

  const [form, setForm] = useState({
    paymentEnabled: false,
    paymentRequired: true,
    stripeMode: "test" as "test" | "live",
    reportPrice: "19.00",
    currency: "USD",
    freeReports: "0",
    discountPercent: "0",
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const s = data?.settings;
    if (!s) return;
    setForm({
      paymentEnabled: s.payment_enabled,
      paymentRequired: s.payment_required,
      stripeMode: (s.stripe_mode === "live" ? "live" : "test") as "test" | "live",
      reportPrice: Number(s.report_price).toFixed(2),
      currency: s.currency,
      freeReports: String(s.free_reports),
      discountPercent: String(s.discount_percent),
    });
  }, [data?.settings]);

  const price = Number(form.reportPrice) || 0;
  const discount = Math.min(100, Math.max(0, Number(form.discountPercent) || 0));
  const effective = Math.max(0, Math.round(price * (1 - discount / 100) * 100) / 100);
  const payments = (payData?.payments ?? []) as any[];

  const onSave = async () => {
    setSaving(true);
    try {
      await save({
        data: {
          paymentEnabled: form.paymentEnabled,
          paymentRequired: form.paymentRequired,
          stripeMode: form.stripeMode,
          reportPrice: Number(form.reportPrice),
          currency: form.currency,
          freeReports: Number(form.freeReports),
          discountPercent: Number(form.discountPercent),
        },
      });
      toast.success("Payment settings saved. New checkouts use these values immediately.");
      qc.invalidateQueries({ queryKey: ["payment-settings"] });
    } catch (e: any) {
      toast.error(e?.message ?? "Failed to save");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-medium">Payment Settings</h2>
        <p className="text-sm text-muted-foreground">
          Every checkout reads the price and currency from here at the moment it is created — change them any time, no
          redeploy needed.
        </p>
      </div>

      {!data?.stripeConfigured && (
        <Card className="border-destructive/40">
          <CardContent className="py-4 text-sm">
            Stripe is not connected yet. Add the Stripe <strong>test</strong> secret key in the backend secrets, then
            enable payments below.
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <CreditCard className="h-4 w-4" /> Stripe checkout
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex items-center justify-between rounded-lg border border-border p-3">
            <div>
              <Label className="text-sm">Payments enabled</Label>
              <p className="text-xs text-muted-foreground">Turn the whole Stripe flow on or off.</p>
            </div>
            <Switch
              checked={form.paymentEnabled}
              onCheckedChange={(v) => setForm((f) => ({ ...f, paymentEnabled: v }))}
            />
          </div>

          <div className="flex items-center justify-between rounded-lg border border-border p-3">
            <div>
              <Label className="text-sm">Payment required for reports</Label>
              <p className="text-xs text-muted-foreground">
                Off means reports generate for free even while payments are enabled.
              </p>
            </div>
            <Switch
              checked={form.paymentRequired}
              onCheckedChange={(v) => setForm((f) => ({ ...f, paymentRequired: v }))}
            />
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <Label className="text-xs">Stripe mode</Label>
              <Select
                value={form.stripeMode}
                onValueChange={(v) => setForm((f) => ({ ...f, stripeMode: v as "test" | "live" }))}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="test">Test</SelectItem>
                  <SelectItem value="live" disabled>Live (not configured)</SelectItem>
                </SelectContent>
              </Select>
              <p className="mt-1 text-xs text-muted-foreground">
                Live unlocks once live Stripe keys are added — no code changes required.
              </p>
            </div>
            <div>
              <Label className="text-xs">Currency</Label>
              <Input
                value={form.currency}
                maxLength={3}
                onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value.toUpperCase() }))}
              />
            </div>
            <div>
              <Label className="text-xs">Report price</Label>
              <Input
                type="number"
                min={0}
                step="0.01"
                value={form.reportPrice}
                onChange={(e) => setForm((f) => ({ ...f, reportPrice: e.target.value }))}
              />
            </div>
            <div>
              <Label className="text-xs">Discount %</Label>
              <Input
                type="number"
                min={0}
                max={100}
                value={form.discountPercent}
                onChange={(e) => setForm((f) => ({ ...f, discountPercent: e.target.value }))}
              />
            </div>
            <div>
              <Label className="text-xs">Free reports per user</Label>
              <Input
                type="number"
                min={0}
                value={form.freeReports}
                onChange={(e) => setForm((f) => ({ ...f, freeReports: e.target.value }))}
              />
              <p className="mt-1 text-xs text-muted-foreground">
                0 disables the free allowance. Otherwise each user's first N reports skip checkout.
              </p>
            </div>
            <div className="flex items-end">
              <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm">
                Customers pay{" "}
                <strong>
                  {effective.toFixed(2)} {form.currency}
                </strong>
                {discount > 0 && (
                  <span className="text-muted-foreground"> (was {price.toFixed(2)})</span>
                )}
              </div>
            </div>
          </div>

          <Button onClick={onSave} disabled={saving}>
            <Save className="mr-2 h-4 w-4" /> {saving ? "Saving…" : "Save payment settings"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Payment records ({payments.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {payments.length === 0 ? (
            <p className="text-sm text-muted-foreground">No payments yet.</p>
          ) : (
            <div className="divide-y divide-border">
              {payments.map((p) => (
                <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{p.questionnaires?.title ?? p.questionnaire_id}</p>
                    <p className="text-xs text-muted-foreground">
                      {p.profiles?.email ?? p.user_id} · {new Date(p.created_at).toLocaleString()} ·{" "}
                      <code className="text-[11px]">{p.stripe_session_id}</code>
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-medium">
                      {Number(p.amount).toFixed(2)} {p.currency}
                    </span>
                    <Badge variant="outline">{p.stripe_mode}</Badge>
                    <Badge
                      variant={p.status === "paid" ? "default" : p.status === "failed" ? "destructive" : "secondary"}
                    >
                      {p.status}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}