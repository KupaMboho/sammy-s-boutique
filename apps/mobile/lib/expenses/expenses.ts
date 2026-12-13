import type { ExpenseCategory, ExpenseForm } from "@sammys/core";
import type { Db } from "../db/port";
import { type WriteContext, insertRow, shared, updateRow } from "../db/writeLocal";

export interface Expense {
  readonly id: string;
  readonly spentOn: string;
  readonly category: ExpenseCategory;
  readonly amountUsdCents: number;
  readonly method: string | null;
  readonly note: string | null;
}

interface Row {
  id: string;
  spent_on: string;
  category: ExpenseCategory;
  amount_usd_cents: number;
  method: string | null;
  note: string | null;
}

const toExpense = (r: Row): Expense => ({
  id: r.id,
  spentOn: r.spent_on,
  category: r.category,
  amountUsdCents: r.amount_usd_cents,
  method: r.method,
  note: r.note,
});

export async function listExpenses(db: Db, limit = 200): Promise<Expense[]> {
  const rows = await db.all<Row>(
    `select id, spent_on, category, amount_usd_cents, method, note from expenses
     where deleted_at is null order by spent_on desc, created_at desc limit $limit`,
    { $limit: limit },
  );
  return rows.map(toExpense);
}

export async function loadExpense(db: Db, id: string): Promise<Expense | null> {
  const row = await db.first<Row>(
    `select id, spent_on, category, amount_usd_cents, method, note from expenses
     where id = $id and deleted_at is null`,
    { $id: id },
  );
  return row ? toExpense(row) : null;
}

export async function saveExpense(
  db: Db,
  ctx: WriteContext,
  id: string | null,
  form: ExpenseForm,
): Promise<string> {
  const fields = {
    spent_on: form.spentOn,
    category: form.category,
    amount_usd_cents: form.amountUsd ?? 0,
    method: form.method,
    note: form.note,
  };
  const expenseId = id ?? ctx.newId();
  await db.transaction(async () => {
    if (id) await updateRow(db, ctx, "expenses", id, fields);
    else await insertRow(db, ctx, "expenses", { id: expenseId, ...shared(ctx), ...fields });
  });
  return expenseId;
}

/** Soft delete (rule 7): the row stays, marked, and syncs as a change. */
export async function deleteExpense(db: Db, ctx: WriteContext, id: string): Promise<void> {
  await db.transaction(() => updateRow(db, ctx, "expenses", id, { deleted_at: ctx.now }));
}
