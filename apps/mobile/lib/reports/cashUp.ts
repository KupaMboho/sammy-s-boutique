import { type PaymentMethod, addDays, expectedCash } from "@sammys/core";
import type { Db } from "../db/port";
import { type WriteContext, insertRow, shared, updateRow } from "../db/writeLocal";

export interface CashUp {
  readonly id: string;
  readonly businessDate: string;
  readonly expectedCents: number;
  readonly countedCents: number;
  /** Counted − expected: negative is cash missing. */
  readonly varianceCents: number;
  readonly note: string | null;
}

interface Row {
  id: string;
  business_date: string;
  expected_cash_cents: number;
  counted_cash_cents: number;
  variance_cents: number;
  note: string | null;
}

const toCashUp = (r: Row): CashUp => ({
  id: r.id,
  businessDate: r.business_date,
  expectedCents: r.expected_cash_cents,
  countedCents: r.counted_cash_cents,
  varianceCents: r.variance_cents,
  note: r.note,
});

/** Expected cash for one Harare day (core `expectedCash`). */
export async function loadExpectedCash(db: Db, date: string): Promise<number> {
  const rows = await db.all<{ paid_at: string; method: PaymentMethod; amount_cents: number }>(
    `select paid_at, method, amount_cents from payments
     where deleted_at is null and method = 'cash' and paid_at >= $from and paid_at < $to`,
    { $from: `${addDays(date, -1)}T00:00:00.000Z`, $to: `${addDays(date, 2)}T00:00:00.000Z` },
  );
  return expectedCash(
    rows.map((r) => ({ paidAt: r.paid_at, method: r.method, amountCents: r.amount_cents })),
    date,
  );
}

export async function loadCashUp(db: Db, date: string): Promise<CashUp | null> {
  const row = await db.first<Row>(
    `select id, business_date, expected_cash_cents, counted_cash_cents, variance_cents, note
     from cash_ups where deleted_at is null and business_date = $date
     order by updated_at desc limit 1`,
    { $date: date },
  );
  return row ? toCashUp(row) : null;
}

export async function recentCashUps(db: Db, limit = 14): Promise<CashUp[]> {
  const rows = await db.all<Row>(
    `select id, business_date, expected_cash_cents, counted_cash_cents, variance_cents, note
     from cash_ups where deleted_at is null order by business_date desc limit $limit`,
    { $limit: limit },
  );
  return rows.map(toCashUp);
}

/**
 * Records the count for a day. Counting again the same day updates that day's
 * row (with the expected figure recalculated), so there is one cash-up per day.
 */
export async function saveCashUp(
  db: Db,
  ctx: WriteContext,
  input: { readonly date: string; readonly countedCents: number; readonly note: string | null },
): Promise<CashUp> {
  if (!Number.isSafeInteger(input.countedCents) || input.countedCents < 0) {
    throw new RangeError("Enter the cash you counted");
  }
  let saved: CashUp | null = null;
  await db.transaction(async () => {
    const expected = await loadExpectedCash(db, input.date);
    const existing = await loadCashUp(db, input.date);
    const values = {
      expected_cash_cents: expected,
      counted_cash_cents: input.countedCents,
      variance_cents: input.countedCents - expected,
      note: input.note?.trim() || null,
    };
    if (existing) {
      await updateRow(db, ctx, "cash_ups", existing.id, values);
      saved = toCashUp({ ...values, id: existing.id, business_date: input.date });
    } else {
      const id = ctx.newId();
      await insertRow(db, ctx, "cash_ups", {
        id,
        ...shared(ctx),
        business_date: input.date,
        ...values,
      });
      saved = toCashUp({ ...values, id, business_date: input.date });
    }
  });
  if (!saved) throw new Error("Cash-up not saved");
  return saved;
}
