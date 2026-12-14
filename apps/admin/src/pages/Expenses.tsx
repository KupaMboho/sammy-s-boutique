import {
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABELS,
  EXPENSE_COLUMNS,
  type ExpenseCategory,
  type ExpenseFormInput,
  type PeriodKind,
  expenseFormSchema,
  fieldErrors,
  formatCents,
  toCsv,
} from "@sammys/core";
import { type FormEvent, useMemo, useState } from "react";
import { PeriodPicker, usePeriod } from "../components/PeriodPicker";
import {
  Button,
  Empty,
  ErrorNote,
  Field,
  Loading,
  Modal,
  PageHeader,
  Select,
  Table,
  TextInput,
  td,
  tdNum,
} from "../components/ui";
import { useSave, useTable } from "../lib/data";
import { download, showDate, todayInHarare, usd } from "../lib/format";
import type { Expense } from "../lib/rows";
import { isLive } from "../lib/rows";
import { insertOf, updateOf } from "../lib/write";

const label = (category: string) =>
  (EXPENSE_CATEGORY_LABELS as Record<string, string>)[category] ?? category;

export function Expenses() {
  const [kind, setKind] = useState<PeriodKind>("month");
  const period = usePeriod(kind);
  const expenses = useTable<Expense>("expenses");
  const [editing, setEditing] = useState<Expense | "new" | null>(null);
  const remove = useSave((e: Expense, ctx) => [updateOf(ctx, "expenses", e.id, { deleted_at: ctx.now })]);

  const shown = useMemo(
    () =>
      (expenses.data ?? [])
        .filter(isLive)
        .filter((e) => e.spent_on >= period.from && e.spent_on <= period.to)
        .sort((a, b) => (a.spent_on < b.spent_on ? 1 : -1)),
    [expenses.data, period],
  );
  const total = shown.reduce((sum, e) => sum + e.amount_usd_cents, 0);

  function exportCsv() {
    const rows = [...shown].reverse().map((e) => ({
      spentOn: e.spent_on,
      category: label(e.category),
      amountCents: e.amount_usd_cents,
      method: e.method,
      note: e.note,
    }));
    download(`expenses-${period.from}-to-${period.to}.csv`, toCsv(EXPENSE_COLUMNS, rows));
  }

  return (
    <>
      <PageHeader
        title="Expenses"
        subtitle={expenses.data ? `Total for the period: ${usd(total)}` : undefined}
        actions={
          <>
            <Button kind="secondary" onClick={exportCsv} disabled={shown.length === 0}>
              Export CSV
            </Button>
            <Button onClick={() => setEditing("new")}>Add expense</Button>
          </>
        }
      />
      <div className="mb-4">
        <PeriodPicker value={kind} onChange={setKind} />
      </div>
      {expenses.error && <ErrorNote error={expenses.error} />}
      {remove.error && <ErrorNote error={remove.error} />}
      {!expenses.data && !expenses.error && <Loading what="Loading expenses" />}
      {expenses.data &&
        (shown.length === 0 ? (
          <Empty>No expenses in this period.</Empty>
        ) : (
          <Table
            head={[
              { label: "Date" },
              { label: "What" },
              { label: "Paid with" },
              { label: "Note" },
              { label: "Amount", numeric: true },
              { label: "" },
            ]}
          >
            {shown.map((e) => (
              <tr key={e.id} className="hover:bg-surface">
                <td className={td}>{showDate(e.spent_on)}</td>
                <td className={td}>{label(e.category)}</td>
                <td className={td}>{e.method ?? "—"}</td>
                <td className={td}>{e.note ?? "—"}</td>
                <td className={tdNum}>{usd(e.amount_usd_cents)}</td>
                <td className={`${td} whitespace-nowrap text-right`}>
                  <Button kind="quiet" onClick={() => setEditing(e)}>
                    Edit
                  </Button>
                  <Button
                    kind="quiet"
                    disabled={remove.isPending}
                    onClick={() => {
                      if (window.confirm(`Delete the ${label(e.category)} expense of ${usd(e.amount_usd_cents)}?`)) {
                        remove.mutate(e);
                      }
                    }}
                  >
                    Delete
                  </Button>
                </td>
              </tr>
            ))}
          </Table>
        ))}
      {editing && <ExpenseDialog expense={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function ExpenseDialog({ expense, onClose }: { readonly expense: Expense | null; readonly onClose: () => void }) {
  const [form, setForm] = useState<ExpenseFormInput>({
    spentOn: expense?.spent_on ?? todayInHarare(),
    category: (expense?.category as ExpenseCategory | undefined) ?? "transport",
    amountUsd: expense ? formatCents(expense.amount_usd_cents) : "",
    method: expense?.method ?? "",
    note: expense?.note ?? "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useSave((values: ReturnType<typeof expenseFormSchema.parse>, ctx) => {
    const row = {
      spent_on: values.spentOn,
      category: values.category,
      amount_usd_cents: values.amountUsd ?? 0,
      method: values.method,
      note: values.note,
    };
    return [expense ? updateOf(ctx, "expenses", expense.id, row) : insertOf(ctx, "expenses", row)];
  });
  const set = (key: keyof ExpenseFormInput) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = expenseFormSchema.safeParse(form);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    save.mutate(parsed.data, { onSuccess: onClose });
  }

  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={expense ? "Edit expense" : "Add expense"}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Date" error={errors.spentOn}>
          <TextInput type="date" value={form.spentOn} onChange={set("spentOn")} />
        </Field>
        <Field label="What for" error={errors.category}>
          <Select
            value={form.category}
            onChange={(e) => setForm((f) => ({ ...f, category: e.target.value as ExpenseCategory }))}
          >
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {EXPENSE_CATEGORY_LABELS[c]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Amount (USD)" error={errors.amountUsd}>
          <TextInput inputMode="decimal" value={form.amountUsd} onChange={set("amountUsd")} />
        </Field>
        <Field label="Paid with (optional)" error={errors.method}>
          <TextInput value={form.method} onChange={set("method")} />
        </Field>
        <Field label="Note (optional)" error={errors.note}>
          <TextInput value={form.note} onChange={set("note")} />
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
