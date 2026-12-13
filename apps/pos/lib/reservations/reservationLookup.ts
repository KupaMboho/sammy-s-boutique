import { getDb } from "../db";
import { expireReservation } from "./reservationActions";

export interface ActiveReservation {
  readonly id: string;
  readonly customerId: string;
  /** YYYY-MM-DD */
  readonly collectionDate: string;
  /** ISO8601 instant */
  readonly expiresAt: string;
}

interface ReservationRow {
  id: string;
  customer_id: string;
  collection_date: string;
  expires_at: string;
}

interface ActionContext {
  readonly storeId: string;
  readonly deviceId: string;
  readonly staffId: string;
}

/**
 * Reservations are lazily expired, not cron-driven (no pg_cron job exists) —
 * whoever next reads a customer's reservations here is the one that notices
 * and releases a stale hold, right before returning the still-genuinely-active
 * ones. Self-heals the moment anyone looks; nothing else in the app enacts
 * expiry.
 */
export async function loadActiveReservationsForCustomer(
  customerId: string,
  ctx: ActionContext,
): Promise<readonly ActiveReservation[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<ReservationRow>(
    `select id, customer_id, collection_date, expires_at from reservations
     where customer_id = $customerId and status = 'active'
     order by collection_date`,
    { $customerId: customerId },
  );

  const nowIso = new Date().toISOString();
  const stillActive: ReservationRow[] = [];
  for (const row of rows) {
    if (row.expires_at < nowIso) {
      await expireReservation({ reservationId: row.id, ...ctx });
    } else {
      stillActive.push(row);
    }
  }

  return stillActive.map((row) => ({
    id: row.id,
    customerId: row.customer_id,
    collectionDate: row.collection_date,
    expiresAt: row.expires_at,
  }));
}

export interface ReservationLineForCollection {
  readonly id: string;
  readonly variantId: string;
  readonly description: string;
  readonly qty: number;
}

interface ReservationLineRow {
  id: string;
  variant_id: string;
  qty: number;
  product_name: string;
  size: string | null;
}

export async function loadReservationLines(reservationId: string): Promise<readonly ReservationLineForCollection[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<ReservationLineRow>(
    `select rl.id, rl.variant_id, rl.qty, p.name as product_name, pv.size
     from reservation_lines rl
     join product_variants pv on pv.id = rl.variant_id
     join products p on p.id = pv.product_id
     where rl.reservation_id = $id`,
    { $id: reservationId },
  );
  return rows.map((row) => ({
    id: row.id,
    variantId: row.variant_id,
    description: `${row.product_name}${row.size ? ` — ${row.size}` : ""}`,
    qty: row.qty,
  }));
}

export interface ReservationListEntry {
  readonly reservation: ActiveReservation;
  readonly customerName: string;
  readonly customerPhone: string;
  readonly itemCount: number;
  readonly itemsSummary: string;
  /** Negative when collection is still ahead; 0 on the day itself. */
  readonly daysUntilCollection: number;
  /** Hours until the hold lapses — reservations expire, unlike hires. */
  readonly hoursUntilExpiry: number;
}

interface ReservationListRow {
  id: string;
  customer_id: string;
  collection_date: string;
  expires_at: string;
  full_name: string;
  phone: string;
}

/**
 * Every live reservation, for the reservations list.
 *
 * Keeps the lazy-expiry contract of `loadActiveReservationsForCustomer`: there
 * is no cron job, so whoever reads reservations is what releases stale holds.
 * Reading the whole list is actually the better moment for that than reading
 * one customer's — it sweeps every lapsed hold at once rather than only the
 * ones belonging to whoever happened to be searched for.
 */
export async function loadAllActiveReservations(ctx: ActionContext): Promise<readonly ReservationListEntry[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<ReservationListRow>(
    `select r.id, r.customer_id, r.collection_date, r.expires_at, c.full_name, c.phone
     from reservations r
     join customers c on c.id = r.customer_id
     where r.status = 'active'
     order by r.collection_date`,
  );

  const nowIso = new Date().toISOString();
  const stillActive: ReservationListRow[] = [];
  for (const row of rows) {
    if (row.expires_at < nowIso) {
      await expireReservation({ reservationId: row.id, ...ctx });
    } else {
      stillActive.push(row);
    }
  }
  if (stillActive.length === 0) return [];

  const placeholders = stillActive.map((_unused, index) => `$id${index}`);
  const params = Object.fromEntries(stillActive.map((row, index) => [`$id${index}`, row.id]));
  const lines = await db.getAllAsync<{
    reservation_id: string;
    qty: number;
    product_name: string;
    size: string | null;
  }>(
    `select rl.reservation_id, rl.qty, p.name as product_name, pv.size
     from reservation_lines rl
     join product_variants pv on pv.id = rl.variant_id
     join products p on p.id = pv.product_id
     where rl.reservation_id in (${placeholders.join(",")})`,
    params,
  );

  const byReservation = new Map<string, { count: number; labels: string[] }>();
  for (const line of lines) {
    const entry = byReservation.get(line.reservation_id) ?? { count: 0, labels: [] };
    entry.count += line.qty;
    entry.labels.push(`${line.qty > 1 ? `${line.qty}× ` : ""}${line.product_name}${line.size ? ` ${line.size}` : ""}`);
    byReservation.set(line.reservation_id, entry);
  }

  const today = new Date().toISOString().slice(0, 10);
  const nowMs = Date.now();

  return stillActive.map((row): ReservationListEntry => {
    const entry = byReservation.get(row.id);
    return {
      reservation: {
        id: row.id,
        customerId: row.customer_id,
        collectionDate: row.collection_date,
        expiresAt: row.expires_at,
      },
      customerName: row.full_name,
      customerPhone: row.phone,
      itemCount: entry?.count ?? 0,
      itemsSummary: entry?.labels.join(", ") ?? "",
      daysUntilCollection: Math.round(
        (Date.parse(`${row.collection_date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000,
      ),
      hoursUntilExpiry: Math.max(0, Math.round((Date.parse(row.expires_at) - nowMs) / 3_600_000)),
    };
  });
}
