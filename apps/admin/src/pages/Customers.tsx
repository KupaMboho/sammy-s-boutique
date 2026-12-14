import {
  type CustomerFormInput,
  countsAsSale,
  customerFormSchema,
  fieldErrors,
  saleMoneyFromRows,
} from "@sammys/core";
import { Link } from "@tanstack/react-router";
import { type FormEvent, useMemo, useState } from "react";
import {
  Button,
  Empty,
  ErrorNote,
  Field,
  Loading,
  Modal,
  PageHeader,
  Table,
  TextInput,
  td,
  tdNum,
} from "../components/ui";
import { useSave, useTable } from "../lib/data";
import { showDate, usd } from "../lib/format";
import type { Customer, Payment, Refund, Sale } from "../lib/rows";
import { isLive } from "../lib/rows";
import { insertOf, updateOf } from "../lib/write";

export function Customers() {
  const customers = useTable<Customer>("customers");
  const sales = useTable<Sale>("sales");
  const payments = useTable<Payment>("payments");
  const refunds = useTable<Refund>("refunds");
  const [search, setSearch] = useState("");
  const [owingOnly, setOwingOnly] = useState(false);
  const [editing, setEditing] = useState<Customer | "new" | null>(null);

  const rows = useMemo(() => {
    if (!customers.data || !sales.data || !payments.data || !refunds.data) return null;
    const money = saleMoneyFromRows({ sales: sales.data, payments: payments.data, refunds: refunds.data });
    const needle = search.trim().toLowerCase();
    return customers.data
      .filter(isLive)
      .map((c) => {
        const theirs = sales.data.filter((s) => isLive(s) && s.customer_id === c.id);
        const owed = theirs.reduce((sum, s) => sum + (money.get(s.id)?.balanceCents ?? 0), 0);
        const counted = theirs.filter(countsAsSale);
        const lastSale = theirs.reduce<string | null>((last, s) => (!last || s.sold_at > last ? s.sold_at : last), null);
        const nextDue = theirs
          .filter((s) => s.due_date && (money.get(s.id)?.balanceCents ?? 0) > 0)
          .map((s) => s.due_date ?? "")
          .sort()[0];
        return { c, owed, count: counted.length, lastSale, nextDue: nextDue ?? null };
      })
      .filter((r) => !owingOnly || r.owed > 0)
      .filter(
        (r) =>
          !needle ||
          r.c.name.toLowerCase().includes(needle) ||
          (r.c.phone ?? "").includes(needle) ||
          (r.c.business_name ?? "").toLowerCase().includes(needle),
      )
      .sort((a, b) => b.owed - a.owed || a.c.name.localeCompare(b.c.name));
  }, [customers.data, sales.data, payments.data, refunds.data, search, owingOnly]);

  const error = customers.error ?? sales.error ?? payments.error ?? refunds.error;
  const totalOwed = (rows ?? []).reduce((sum, r) => sum + r.owed, 0);
  return (
    <>
      <PageHeader
        title="Customers"
        subtitle={rows ? `Owed by these customers: ${usd(totalOwed)}` : undefined}
        actions={<Button onClick={() => setEditing("new")}>Add customer</Button>}
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <TextInput
          aria-label="Search customers"
          placeholder="Name, phone or salon"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-xs"
        />
        <label className="flex min-h-12 items-center gap-2 text-sm text-ink">
          <input type="checkbox" className="h-5 w-5" checked={owingOnly} onChange={(e) => setOwingOnly(e.target.checked)} />
          Owing money only
        </label>
      </div>
      {error && <ErrorNote error={error} />}
      {!rows && !error && <Loading what="Loading customers" />}
      {rows &&
        (rows.length === 0 ? (
          <Empty>No customers match.</Empty>
        ) : (
          <Table
            head={[
              { label: "Customer" },
              { label: "Phone" },
              { label: "Sales", numeric: true },
              { label: "Owes", numeric: true },
              { label: "Next due" },
              { label: "Last sale" },
              { label: "" },
            ]}
          >
            {rows.map(({ c, owed, count, lastSale, nextDue }) => (
              <tr key={c.id} className="hover:bg-surface">
                <td className={td}>
                  <span className="text-ink">{c.name}</span>
                  {c.business_name && <span className="block text-xs text-muted">{c.business_name}</span>}
                </td>
                <td className={td}>{c.phone ?? "—"}</td>
                <td className={tdNum}>{count}</td>
                <td className={`${tdNum} ${owed > 0 ? "font-semibold text-danger-fg" : ""}`}>{usd(owed)}</td>
                <td className={td}>{showDate(nextDue)}</td>
                <td className={td}>{lastSale ? showDate(lastSale.slice(0, 10)) : "—"}</td>
                <td className={`${td} text-right`}>
                  <Button kind="quiet" onClick={() => setEditing(c)}>
                    Edit
                  </Button>
                </td>
              </tr>
            ))}
          </Table>
        ))}
      <p className="mt-4 text-sm text-muted">
        Part payments are taken on the phone. See each sale under{" "}
        <Link to="/sales" className="font-semibold text-primary">
          Sales
        </Link>
        .
      </p>
      {editing && <CustomerDialog customer={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function CustomerDialog({ customer, onClose }: { readonly customer: Customer | null; readonly onClose: () => void }) {
  const [form, setForm] = useState<CustomerFormInput>({
    name: customer?.name ?? "",
    phone: customer?.phone ?? "",
    businessName: customer?.business_name ?? "",
    notes: customer?.notes ?? "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useSave((values: ReturnType<typeof customerFormSchema.parse>, ctx) => {
    const row = {
      name: values.name,
      phone: values.phone,
      business_name: values.businessName,
      notes: values.notes,
    };
    return [customer ? updateOf(ctx, "customers", customer.id, row) : insertOf(ctx, "customers", row)];
  });
  const set = (key: keyof CustomerFormInput) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = customerFormSchema.safeParse(form);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    save.mutate(parsed.data, { onSuccess: onClose });
  }

  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={customer ? `Edit ${customer.name}` : "Add customer"}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Name" error={errors.name}>
          <TextInput value={form.name} onChange={set("name")} />
        </Field>
        <Field label="Phone" error={errors.phone}>
          <TextInput type="tel" value={form.phone} onChange={set("phone")} />
        </Field>
        <Field label="Salon or business" error={errors.businessName}>
          <TextInput value={form.businessName} onChange={set("businessName")} />
        </Field>
        <Field label="Notes" error={errors.notes}>
          <TextInput value={form.notes} onChange={set("notes")} />
        </Field>
        {save.error && <ErrorNote error={save.error} />}
        <div className="flex justify-end gap-2">
          <Button kind="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Save"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
