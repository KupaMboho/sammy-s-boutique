import { formatRate, parseRate } from "@sammys/core";
import { type FormEvent, useState } from "react";
import { Button, Card, Empty, ErrorNote, Field, Loading, PageHeader, Table, TextInput, td, tdNum } from "../components/ui";
import { useSave, useTable } from "../lib/data";
import { showDate, todayInHarare } from "../lib/format";
import type { FxRate, Settings as SettingsRow } from "../lib/rows";
import { isLive } from "../lib/rows";
import { insertOf, updateOf } from "../lib/write";

export function Settings() {
  const settings = useTable<SettingsRow>("settings");
  const rates = useTable<FxRate>("fx_rates");
  const row = settings.data?.find(isLive) ?? null;

  if (settings.error) return <ErrorNote error={settings.error} />;
  if (!settings.data) return <Loading what="Loading settings" />;
  if (!row) {
    return <Empty>The shop's settings have not synced yet. Open the app on the phone and sign in to back up.</Empty>;
  }
  return (
    <>
      <PageHeader title="Settings" subtitle="Changes reach the phone and tablet at their next sync." />
      <div className="grid gap-6 lg:grid-cols-2">
        <ShopCard key={row.updated_at} row={row} />
        <RateCard row={row} rates={rates.data ?? []} />
      </div>
    </>
  );
}

function ShopCard({ row }: { readonly row: SettingsRow }) {
  const [form, setForm] = useState({
    business_name: row.business_name,
    tagline: row.tagline,
    phone: row.phone ?? "",
    receipt_footer: row.receipt_footer ?? "",
    low_stock_default: String(row.low_stock_default),
  });
  const [error, setError] = useState<string | null>(null);
  const save = useSave((values: Record<string, unknown>, ctx) => [updateOf(ctx, "settings", row.id, values)]);
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  function submit(event: FormEvent) {
    event.preventDefault();
    const name = form.business_name.trim();
    const low = form.low_stock_default.trim();
    if (!name) return setError("Business name: required");
    if (!/^\d+$/.test(low)) return setError("Low stock level: enter a whole number");
    setError(null);
    save.mutate({
      business_name: name,
      tagline: form.tagline.trim(),
      phone: form.phone.trim() || null,
      receipt_footer: form.receipt_footer.trim() || null,
      low_stock_default: Number(low),
    });
  }

  return (
    <Card title="Shop and receipts">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Business name">
          <TextInput value={form.business_name} onChange={set("business_name")} />
        </Field>
        <Field label="Tagline">
          <TextInput value={form.tagline} onChange={set("tagline")} />
        </Field>
        <Field label="Phone on receipts">
          <TextInput type="tel" value={form.phone} onChange={set("phone")} />
        </Field>
        <Field label="Receipt footer">
          <TextInput value={form.receipt_footer} onChange={set("receipt_footer")} />
        </Field>
        <Field label="Low stock level" hint="Used for products with no reorder level of their own">
          <TextInput inputMode="numeric" value={form.low_stock_default} onChange={set("low_stock_default")} />
        </Field>
        {(error || save.error) && <ErrorNote error={save.error ?? new Error(error ?? "")} />}
        {save.isSuccess && (
          <p role="status" className="rounded-lg bg-success-bg p-2 text-sm text-success-fg">
            Saved.
          </p>
        )}
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save"}
        </Button>
      </form>
    </Card>
  );
}

function RateCard({ row, rates }: { readonly row: SettingsRow; readonly rates: readonly FxRate[] }) {
  const [rate, setRate] = useState("");
  const [date, setDate] = useState(todayInHarare());
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  // The same two writes as the app's setDefaultRate (apps/mobile/lib/settings/fx.ts).
  const save = useSave((input: { rate: number; date: string; note: string }, ctx) => [
    updateOf(ctx, "settings", row.id, { default_zar_per_usd_e4: input.rate }),
    insertOf(ctx, "fx_rates", {
      effective_date: input.date,
      zar_per_usd_e4: input.rate,
      note: input.note.trim() || null,
    }),
  ]);
  const history = rates
    .filter(isLive)
    .sort((a, b) => (a.effective_date < b.effective_date ? 1 : a.effective_date > b.effective_date ? -1 : a.created_at < b.created_at ? 1 : -1))
    .slice(0, 12);

  function submit(event: FormEvent) {
    event.preventDefault();
    let parsed: number;
    try {
      parsed = parseRate(rate);
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setError("Date: use the form 2026-12-15");
      return;
    }
    setError(null);
    save.mutate({ rate: parsed, date, note }, { onSuccess: () => setRate("") });
  }

  return (
    <Card title="Exchange rate">
      <p className="mb-4 text-sm text-muted">
        Now R{formatRate(row.default_zar_per_usd_e4)} per US$. New purchases start from this rate; past purchases keep
        their own.
      </p>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-3">
        <Field label="Rand per US$">
          <TextInput inputMode="decimal" placeholder="18.25" value={rate} onChange={(e) => setRate(e.target.value)} />
        </Field>
        <Field label="From">
          <TextInput type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Note">
          <TextInput value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {(error || save.error) && (
          <div className="sm:col-span-3">
            <ErrorNote error={save.error ?? new Error(error ?? "")} />
          </div>
        )}
        <div className="sm:col-span-3">
          <Button type="submit" disabled={save.isPending || rate.trim() === ""}>
            {save.isPending ? "Saving…" : "Set rate"}
          </Button>
        </div>
      </form>
      {history.length > 0 && (
        <div className="mt-6">
          <Table head={[{ label: "From" }, { label: "Rate", numeric: true }, { label: "Note" }]}>
            {history.map((r) => (
              <tr key={r.id}>
                <td className={td}>{showDate(r.effective_date)}</td>
                <td className={tdNum}>R{formatRate(r.zar_per_usd_e4)}</td>
                <td className={td}>{r.note ?? "—"}</td>
              </tr>
            ))}
          </Table>
        </div>
      )}
    </Card>
  );
}
