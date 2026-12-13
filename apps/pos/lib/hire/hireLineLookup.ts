import { type DamageFeeTier, type HirePolicy, type UnsyncedReturnEvent, projectHireLineOutstanding } from "@sammys/core";
import { getDb } from "../db";

export interface OpenAgreementSummary {
  readonly id: string;
  readonly customerId: string;
  readonly hirePolicyId: string;
  readonly transactionId: string;
  readonly dueDate: string;
  readonly status: string;
}

export interface HireLineForReturn {
  readonly id: string;
  readonly variantId: string;
  readonly description: string;
  readonly qtyOut: number;
  /** Projected (synced row + local unsynced events), not the raw synced-only column. */
  readonly qtyReturned: number;
  readonly qtyLost: number;
  readonly qtyDamaged: number;
  readonly qtyOutstanding: number;
  readonly depositCentsPerUnit: number;
  readonly replacementValueCents: number | null;
  readonly dueDate: string;
}

interface HireLineRow {
  id: string;
  variant_id: string;
  qty_out: number;
  qty_returned: number;
  qty_lost: number;
  qty_damaged: number;
  deposit_cents_per_unit: number;
  due_date: string;
  product_name: string;
  size: string | null;
  replacement_value_cents: number | null;
}

/**
 * Lines still outstanding on an agreement, replaying any local return events not
 * yet round-tripped through the server (packages/core's projectHireLineOutstanding
 * — hire_lines' running totals are server-trigger-derived, never locally UPDATEd
 * directly, the same reasoning as stock levels).
 */
export async function loadHireLinesForAgreement(agreementId: string): Promise<readonly HireLineForReturn[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<HireLineRow>(
    `select hl.id, hl.variant_id, hl.qty_out, hl.qty_returned, hl.qty_lost, hl.qty_damaged,
            hl.deposit_cents_per_unit, hl.due_date, p.name as product_name, pv.size,
            pv.replacement_value_cents
     from hire_lines hl
     join product_variants pv on pv.id = hl.variant_id
     join products p on p.id = pv.product_id
     where hl.hire_agreement_id = $agreementId`,
    { $agreementId: agreementId },
  );

  const events: readonly UnsyncedReturnEvent[] =
    rows.length === 0
      ? []
      : await (async () => {
          const placeholders = rows.map((_, index) => `$id${index}`);
          const params = Object.fromEntries(rows.map((row, index) => [`$id${index}`, row.id]));
          const unsynced = await db.getAllAsync<{ hire_line_id: string; qty: number; condition: string }>(
            `select hrle.hire_line_id, hrle.qty, hrle.condition
             from hire_return_line_events hrle
             join _outbox o on o."table" = 'hire_return_line_events' and o.row_id = hrle.id
             where o.status != 'synced' and hrle.hire_line_id in (${placeholders.join(",")})`,
            params,
          );
          return unsynced.map((row) => ({
            hireLineId: row.hire_line_id,
            qty: row.qty,
            condition: row.condition as "ok" | "damaged" | "lost",
          }));
        })();

  return rows
    .map((row): HireLineForReturn => {
      const projected = projectHireLineOutstanding(
        {
          id: row.id,
          qtyOut: row.qty_out,
          qtyReturned: row.qty_returned,
          qtyLost: row.qty_lost,
          qtyDamaged: row.qty_damaged,
        },
        events,
      );
      return {
        id: row.id,
        variantId: row.variant_id,
        description: `${row.product_name}${row.size ? ` — ${row.size}` : ""}`,
        qtyOut: row.qty_out,
        qtyReturned: projected.qtyReturned,
        qtyLost: projected.qtyLost,
        qtyDamaged: projected.qtyDamaged,
        qtyOutstanding: projected.qtyOutstanding,
        depositCentsPerUnit: row.deposit_cents_per_unit,
        replacementValueCents: row.replacement_value_cents,
        dueDate: row.due_date,
      };
    })
    .filter((line) => line.qtyOutstanding > 0);
}

/**
 * How much of this agreement's flat deposit (ADR-011) is still available to
 * apply against a return — held minus whatever prior return events already
 * refunded/applied/forfeited. Server-trigger-derived from deposit_ledger
 * (which never syncs down itself) onto hire_agreements.deposit_remaining_cents,
 * the same "derive, don't mutate" shape as hire_lines' own running totals.
 */
export async function loadDepositRemainingForAgreement(agreementId: string): Promise<number> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ deposit_remaining_cents: number }>(
    `select deposit_remaining_cents from hire_agreements where id = $id`,
    { $id: agreementId },
  );
  return row?.deposit_remaining_cents ?? 0;
}

interface PolicyRow {
  id: string;
  effective_from: string;
  hire_period_days: number;
  grace_period_days: number;
  late_fee_cents_per_day: number;
  default_deposit_cents: number;
}

/**
 * The policy that actually applied when this hire was issued — never "whatever
 * hire_policies row is current now" (ADR-007: raising a fee must not rewrite
 * what a past hire owes).
 */
export async function loadHirePolicyById(hirePolicyId: string): Promise<HirePolicy | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<PolicyRow>(
    `select id, effective_from, hire_period_days, grace_period_days, late_fee_cents_per_day, default_deposit_cents
     from hire_policies where id = $id`,
    { $id: hirePolicyId },
  );
  if (!row) return null;
  return {
    id: row.id,
    effectiveFrom: new Date(row.effective_from),
    hirePeriodDays: row.hire_period_days,
    gracePeriodDays: row.grace_period_days,
    lateFeeCentsPerDay: row.late_fee_cents_per_day,
    defaultDepositCents: row.default_deposit_cents,
  };
}

interface DamageTierRow {
  id: string;
  label: string;
  condition: "damaged" | "lost";
  basis: "fixed_cents" | "pct_of_deposit" | "pct_of_replacement";
  amount_cents: number | null;
  percent_bp: number | null;
}

export async function loadActiveDamageFeeTiers(): Promise<readonly DamageFeeTier[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<DamageTierRow>(
    `select id, label, condition, basis, amount_cents, percent_bp from damage_fee_tiers
     where is_active = 1 order by sort_order, label`,
  );
  return rows.map((row) => ({
    id: row.id,
    label: row.label,
    condition: row.condition,
    basis: row.basis,
    amountCents: row.amount_cents,
    percentBp: row.percent_bp,
  }));
}

export interface OutstandingReturn {
  readonly agreement: OpenAgreementSummary;
  readonly customerName: string;
  readonly customerPhone: string;
  /** The original hire's receipt reference, for a cashier holding the slip. */
  readonly deviceReference: string | null;
  /** Items still out: qty_out minus everything already returned/lost/damaged. */
  readonly itemsOutstanding: number;
  /** Short human summary of what's still out, e.g. "Bachelor Gown L, Cap". */
  readonly itemsSummary: string;
  readonly depositRemainingCents: number;
  /** Negative when not yet due; 0 on the due date itself. */
  readonly daysOverdue: number;
}

interface OutstandingRow {
  id: string;
  customer_id: string;
  hire_policy_id: string;
  transaction_id: string;
  due_date: string;
  status: string;
  deposit_remaining_cents: number | null;
  full_name: string;
  phone: string;
  device_reference: string | null;
}

interface OutstandingLineRow {
  hire_agreement_id: string;
  hire_line_id: string;
  qty_out: number;
  qty_returned: number;
  qty_lost: number;
  qty_damaged: number;
  product_name: string;
  size: string | null;
}

function wholeDaysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 86_400_000);
}

/**
 * Every hire with something still out, for the returns list.
 *
 * Outstanding counts are **projected**, not read straight off `hire_lines`:
 * those running totals are maintained by a server trigger from the append-only
 * event stream, so a partial return taken offline hasn't moved them yet. Using
 * the raw columns would tell a cashier a gown is still out minutes after they
 * took it back (packages/core's projectHireLineOutstanding, same reasoning as
 * stock levels).
 */
export async function loadOutstandingReturns(): Promise<readonly OutstandingReturn[]> {
  const db = await getDb();
  const [rows, lineRows, unsynced] = await Promise.all([
    db.getAllAsync<OutstandingRow>(
      `select ha.id, ha.customer_id, ha.hire_policy_id, ha.transaction_id, ha.due_date, ha.status,
              ha.deposit_remaining_cents, c.full_name, c.phone, t.device_reference
       from hire_agreements ha
       join customers c on c.id = ha.customer_id
       left join transactions t on t.id = ha.transaction_id
       where ha.status in ('active', 'partially_returned', 'overdue')`,
    ),
    db.getAllAsync<OutstandingLineRow>(
      `select hl.hire_agreement_id, hl.id as hire_line_id, hl.qty_out, hl.qty_returned, hl.qty_lost,
              hl.qty_damaged, p.name as product_name, pv.size
       from hire_lines hl
       join product_variants pv on pv.id = hl.variant_id
       join products p on p.id = pv.product_id
       join hire_agreements ha on ha.id = hl.hire_agreement_id
       where ha.status in ('active', 'partially_returned', 'overdue')`,
    ),
    db.getAllAsync<{ hire_line_id: string; qty: number; condition: string }>(
      `select hrle.hire_line_id, hrle.qty, hrle.condition
       from hire_return_line_events hrle
       join _outbox o on o."table" = 'hire_return_line_events' and o.row_id = hrle.id
       where o.status != 'synced'`,
    ),
  ]);

  const events: readonly UnsyncedReturnEvent[] = unsynced.map((row) => ({
    hireLineId: row.hire_line_id,
    qty: row.qty,
    condition: row.condition as "ok" | "damaged" | "lost",
  }));

  const byAgreement = new Map<string, { outstanding: number; labels: string[] }>();
  for (const line of lineRows) {
    const projected = projectHireLineOutstanding(
      {
        id: line.hire_line_id,
        qtyOut: line.qty_out,
        qtyReturned: line.qty_returned,
        qtyLost: line.qty_lost,
        qtyDamaged: line.qty_damaged,
      },
      events,
    );
    if (projected.qtyOutstanding <= 0) continue;
    const entry = byAgreement.get(line.hire_agreement_id) ?? { outstanding: 0, labels: [] };
    entry.outstanding += projected.qtyOutstanding;
    entry.labels.push(
      `${projected.qtyOutstanding > 1 ? `${projected.qtyOutstanding}× ` : ""}${line.product_name}${line.size ? ` ${line.size}` : ""}`,
    );
    byAgreement.set(line.hire_agreement_id, entry);
  }

  const today = new Date().toISOString().slice(0, 10);

  return rows
    .map((row): OutstandingReturn => {
      const entry = byAgreement.get(row.id);
      return {
        agreement: {
          id: row.id,
          customerId: row.customer_id,
          hirePolicyId: row.hire_policy_id,
          transactionId: row.transaction_id,
          dueDate: row.due_date,
          status: row.status,
        },
        customerName: row.full_name,
        customerPhone: row.phone,
        deviceReference: row.device_reference,
        itemsOutstanding: entry?.outstanding ?? 0,
        itemsSummary: entry?.labels.join(", ") ?? "",
        depositRemainingCents: row.deposit_remaining_cents ?? 0,
        daysOverdue: wholeDaysBetween(`${row.due_date}T00:00:00Z`, `${today}T00:00:00Z`),
      };
    })
    // An agreement whose lines are all back is only still "active" because the
    // status update hasn't synced yet — it isn't an outstanding return.
    .filter((entry) => entry.itemsOutstanding > 0);
}

export interface ReturnHistoryItem {
  readonly description: string;
  readonly qty: number;
  readonly condition: "ok" | "damaged" | "lost";
  readonly lateFeeCents: number;
  readonly damageFeeCents: number;
  readonly daysLate: number;
}

export interface ReturnHistoryEntry {
  readonly id: string;
  readonly occurredAt: string;
  readonly customerName: string;
  readonly customerPhone: string;
  readonly staffName: string | null;
  /** The return's own fee/refund receipt reference, when money moved. */
  readonly deviceReference: string | null;
  readonly items: readonly ReturnHistoryItem[];
  readonly feesChargedCents: number;
  readonly refundedCents: number;
  readonly note: string | null;
}

interface ReturnRow {
  id: string;
  occurred_at: string;
  note: string | null;
  transaction_id: string | null;
  full_name: string;
  phone: string;
  staff_name: string | null;
  device_reference: string | null;
}

interface ReturnEventRow {
  hire_return_id: string;
  qty: number;
  condition: string;
  days_late: number;
  late_fee_cents: number;
  damage_fee_cents: number;
  product_name: string;
  size: string | null;
}

/**
 * Past returns, newest first — the record to reach for when a customer disputes
 * what they brought back, what condition it was in, or what they were charged.
 *
 * Reads the local mirror so it works offline like everything else at the
 * counter. `hire_returns`/`hire_return_line_events` are pulled as well as
 * pushed (TABLE_SYNC_SCOPE) precisely so this history survives a reinstall or
 * a replacement tablet — a dispute can surface months after the return.
 *
 * The refund figure comes from the return's own `payments` rows rather than
 * `deposit_ledger`: the ledger is push-only and never comes back down, whereas
 * payments are pulled, so this stays correct on a device that didn't process
 * the return itself.
 */
export async function loadReturnHistory(limit = 200): Promise<readonly ReturnHistoryEntry[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<ReturnRow>(
    `select hr.id, hr.occurred_at, hr.note, hr.transaction_id,
            c.full_name, c.phone, s.full_name as staff_name, t.device_reference
     from hire_returns hr
     join hire_agreements ha on ha.id = hr.hire_agreement_id
     join customers c on c.id = ha.customer_id
     left join staff s on s.id = hr.staff_id
     left join transactions t on t.id = hr.transaction_id
     order by hr.occurred_at desc
     limit $limit`,
    { $limit: limit },
  );
  if (rows.length === 0) return [];

  const placeholders = rows.map((_unused, index) => `$id${index}`);
  const params = Object.fromEntries(rows.map((row, index) => [`$id${index}`, row.id]));

  const [events, refunds] = await Promise.all([
    db.getAllAsync<ReturnEventRow>(
      `select e.hire_return_id, e.qty, e.condition, e.days_late, e.late_fee_cents, e.damage_fee_cents,
              p.name as product_name, pv.size
       from hire_return_line_events e
       join hire_lines hl on hl.id = e.hire_line_id
       join product_variants pv on pv.id = hl.variant_id
       join products p on p.id = pv.product_id
       where e.hire_return_id in (${placeholders.join(",")})`,
      params,
    ),
    db.getAllAsync<{ transaction_id: string; refunded: number }>(
      `select transaction_id, sum(amount_cents) as refunded from payments
       where direction = 'out' group by transaction_id`,
    ),
  ]);

  const refundByTransaction = new Map(refunds.map((row) => [row.transaction_id, row.refunded]));
  const eventsByReturn = new Map<string, ReturnHistoryItem[]>();
  for (const event of events) {
    const list = eventsByReturn.get(event.hire_return_id) ?? [];
    list.push({
      description: `${event.product_name}${event.size ? ` ${event.size}` : ""}`,
      qty: event.qty,
      condition: event.condition as "ok" | "damaged" | "lost",
      lateFeeCents: event.late_fee_cents,
      damageFeeCents: event.damage_fee_cents,
      daysLate: event.days_late,
    });
    eventsByReturn.set(event.hire_return_id, list);
  }

  return rows.map((row): ReturnHistoryEntry => {
    const items = eventsByReturn.get(row.id) ?? [];
    return {
      id: row.id,
      occurredAt: row.occurred_at,
      customerName: row.full_name,
      customerPhone: row.phone,
      staffName: row.staff_name,
      deviceReference: row.device_reference,
      items,
      feesChargedCents: items.reduce((sum, item) => sum + item.lateFeeCents + item.damageFeeCents, 0),
      refundedCents: row.transaction_id ? (refundByTransaction.get(row.transaction_id) ?? 0) : 0,
      note: row.note,
    };
  });
}
