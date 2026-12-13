import type { Db } from "../db/port";
import { type WriteContext, insertRow, shared } from "../db/writeLocal";

export interface Customer {
  readonly id: string;
  readonly name: string;
  readonly phone: string | null;
  readonly businessName: string | null;
}

/** By name, phone or salon name; the most recently added first when the query is empty. */
export async function searchCustomers(db: Db, query: string, limit = 20): Promise<Customer[]> {
  const q = `%${query.trim().replace(/[%_]/g, "")}%`;
  const rows = await db.all<{
    id: string;
    name: string;
    phone: string | null;
    business_name: string | null;
  }>(
    `select id, name, phone, business_name from customers
     where deleted_at is null
       and (name like $q or coalesce(phone, '') like $q or coalesce(business_name, '') like $q)
     order by case when $q = '%%' then created_at end desc, name collate nocase
     limit $limit`,
    { $q: q, $limit: limit },
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    phone: r.phone,
    businessName: r.business_name,
  }));
}

export async function createCustomer(
  db: Db,
  ctx: WriteContext,
  input: { readonly name: string; readonly phone: string; readonly businessName: string },
): Promise<Customer> {
  const name = input.name.trim();
  if (!name) throw new Error("Customer name is required");
  const customer: Customer = {
    id: ctx.newId(),
    name,
    phone: input.phone.trim() || null,
    businessName: input.businessName.trim() || null,
  };
  await db.transaction(() =>
    insertRow(db, ctx, "customers", {
      id: customer.id,
      ...shared(ctx),
      name: customer.name,
      phone: customer.phone,
      business_name: customer.businessName,
      notes: null,
    }),
  );
  return customer;
}
