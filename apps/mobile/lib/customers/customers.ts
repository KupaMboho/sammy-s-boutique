import type { CustomerForm, SaleStatus } from "@sammys/core";
import type { Db } from "../db/port";
import { type WriteContext, insertRow, shared, updateRow } from "../db/writeLocal";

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

export interface CustomerDetail extends Customer {
  readonly notes: string | null;
}

export interface CustomerListItem extends Customer {
  readonly salesCount: number;
  readonly lastSaleAt: string | null;
}

/** Everyone, A–Z, with how often they've bought. Balances come from listAccounts. */
export async function listCustomers(db: Db, query = ""): Promise<CustomerListItem[]> {
  const q = `%${query.trim().replace(/[%_]/g, "")}%`;
  const rows = await db.all<{
    id: string;
    name: string;
    phone: string | null;
    business_name: string | null;
    sales_count: number;
    last_sale_at: string | null;
  }>(
    `select c.id, c.name, c.phone, c.business_name,
            (select count(*) from sales s where s.customer_id = c.id and s.deleted_at is null
               and s.status not in ('voided','cancelled')) as sales_count,
            (select max(s.sold_at) from sales s where s.customer_id = c.id and s.deleted_at is null) as last_sale_at
     from customers c
     where c.deleted_at is null
       and (c.name like $q or coalesce(c.phone, '') like $q or coalesce(c.business_name, '') like $q)
     order by c.name collate nocase`,
    { $q: q },
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    phone: r.phone,
    businessName: r.business_name,
    salesCount: r.sales_count,
    lastSaleAt: r.last_sale_at,
  }));
}

export async function loadCustomer(db: Db, id: string): Promise<CustomerDetail | null> {
  const r = await db.first<{
    id: string;
    name: string;
    phone: string | null;
    business_name: string | null;
    notes: string | null;
  }>(
    "select id, name, phone, business_name, notes from customers where id = $id and deleted_at is null",
    { $id: id },
  );
  return r
    ? { id: r.id, name: r.name, phone: r.phone, businessName: r.business_name, notes: r.notes }
    : null;
}

/** Adds (id null) or updates a customer. Returns the id. */
export async function saveCustomer(
  db: Db,
  ctx: WriteContext,
  id: string | null,
  form: CustomerForm,
): Promise<string> {
  const values = {
    name: form.name,
    phone: form.phone,
    business_name: form.businessName,
    notes: form.notes,
  };
  const customerId = id ?? ctx.newId();
  await db.transaction(async () => {
    if (id) await updateRow(db, ctx, "customers", id, values);
    else await insertRow(db, ctx, "customers", { id: customerId, ...shared(ctx), ...values });
  });
  return customerId;
}

export interface CustomerSale {
  readonly id: string;
  readonly receiptNo: string;
  readonly soldAt: string;
  readonly kind: "sale" | "layby" | "credit";
  readonly status: SaleStatus;
  readonly totalCents: number;
}

/** A customer's sales, newest first. */
export async function customerSales(
  db: Db,
  customerId: string,
  limit = 100,
): Promise<CustomerSale[]> {
  const rows = await db.all<{
    id: string;
    receipt_no: string;
    sold_at: string;
    kind: "sale" | "layby" | "credit";
    status: SaleStatus;
    total_cents: number;
  }>(
    `select id, receipt_no, sold_at, kind, status, total_cents from sales
     where customer_id = $id and deleted_at is null
     order by sold_at desc, id desc limit $limit`,
    { $id: customerId, $limit: limit },
  );
  return rows.map((r) => ({
    id: r.id,
    receiptNo: r.receipt_no,
    soldAt: r.sold_at,
    kind: r.kind,
    status: r.status,
    totalCents: r.total_cents,
  }));
}
