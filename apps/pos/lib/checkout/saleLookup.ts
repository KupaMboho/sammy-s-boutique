import { getDb } from "../db";

export interface PastSale {
  readonly id: string;
  readonly device_reference: string;
  readonly occurred_at: string;
  readonly total_cents: number;
  readonly customer_name: string | null;
  readonly customer_phone: string | null;
}

/**
 * Finds a past sale to hand money back against.
 *
 * Across every shift, not just the one at the till. A customer bringing
 * something back next week is the ordinary case, and a refund that can only
 * reach today's takings is a refund that cannot be done — which is how a
 * shop ends up handing cash out of the drawer with no record behind it.
 *
 * Phone first among the search terms because it is what a customer remembers
 * (BRIEF domain notes); the receipt reference and the name are there for when
 * they have the slip or gave a name.
 *
 * Voided sales are excluded: there is nothing to give back on a sale that was
 * already reversed in full, and offering one invites refunding it twice.
 *
 * Local SQLite, so it works with the network down like everything else the
 * counter does.
 */
export async function searchRefundableSales(term: string): Promise<readonly PastSale[]> {
  const trimmed = term.trim();
  if (trimmed === "") return [];

  const db = await getDb();
  return db.getAllAsync<PastSale>(
    `select t.id, t.device_reference, t.occurred_at, t.total_cents,
            c.full_name as customer_name, c.phone as customer_phone
     from transactions t
     left join customers c on c.id = t.customer_id
     where t.type = 'sale'
       and not exists (
         select 1 from transactions v
          where v.reverses_transaction_id = t.id and v.type = 'void'
       )
       and (c.phone like $q or t.device_reference like $q or c.full_name like $q)
     order by t.occurred_at desc
     limit 25`,
    { $q: `%${trimmed}%` },
  );
}
