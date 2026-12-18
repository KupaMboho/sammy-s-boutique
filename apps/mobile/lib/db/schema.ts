/**
 * The device's SQLite schema: the source of truth on the device (docs/DATA_MODEL.md).
 *
 * Mirrors the Postgres schema in docs/PLAN.md §3, minus `owner_id` and
 * `server_updated_at` (server-only). Types: TEXT for UUIDs, enums, dates and
 * ISO-8601 UTC timestamps (they sort correctly as text); INTEGER for cents,
 * quantities, rates (×10 000) and booleans (0/1). No REAL anywhere: money is never
 * a float (rule 1).
 *
 * No foreign keys: rows arrive by sync in any order, and a sale line must not be
 * rejected because its product row lands a second later. Integrity is checked in
 * packages/core and by the server.
 *
 * Every synced table carries the five shared columns (rule 6):
 *   id, created_at, updated_at, deleted_at, device_id
 *
 * Migrations are append-only: never edit a shipped entry, add a new one. Applied in
 * order and tracked with `PRAGMA user_version` (lib/db/migrate.ts).
 */

const SHARED = `
    id text primary key,
    created_at text not null,
    updated_at text not null,
    deleted_at text,
    device_id text not null`;

export const MIGRATIONS: readonly string[] = [
  // v1: full v1 data model
  `
  create table settings (${SHARED},
    business_name text not null,
    tagline text not null,
    receipt_footer text,
    phone text,
    default_zar_per_usd_e4 integer not null check (default_zar_per_usd_e4 > 0),
    low_stock_default integer not null default 3
  );

  create table fx_rates (${SHARED},
    effective_date text not null,
    zar_per_usd_e4 integer not null check (zar_per_usd_e4 > 0),
    note text
  );

  create table categories (${SHARED},
    key text not null,
    name text not null,
    sort_order integer not null default 0
  );

  create table products (${SHARED},
    category_id text,
    name text not null,
    brand_code text,
    variant text,
    sell_price_usd_cents integer check (sell_price_usd_cents >= 0),
    list_cost_zar_cents integer check (list_cost_zar_cents >= 0),
    avg_cost_usd_cents integer,
    pack_size integer not null default 1 check (pack_size > 0),
    reorder_level integer,
    photo_path text,
    barcode text,
    is_active integer not null default 1,
    needs_review integer not null default 0,
    review_note text
  );
  create index idx_products_category on products (category_id);
  create index idx_products_name on products (name);

  create table price_rules (${SHARED},
    product_id text not null,
    buy_qty integer not null check (buy_qty >= 2),
    bundle_price_usd_cents integer not null check (bundle_price_usd_cents >= 0),
    is_active integer not null default 1
  );
  create index idx_price_rules_product on price_rules (product_id);

  create table suppliers (${SHARED},
    name text not null,
    country text,
    currency text not null default 'ZAR',
    contact_name text,
    phone text,
    notes text
  );

  create table customers (${SHARED},
    name text not null,
    phone text,
    business_name text,
    notes text
  );
  create index idx_customers_name on customers (name);

  create table purchases (${SHARED},
    supplier_id text,
    purchased_on text not null,
    currency text not null default 'ZAR' check (currency in ('ZAR','USD')),
    zar_per_usd_e4 integer not null check (zar_per_usd_e4 > 0),
    goods_total_zar_cents integer not null,
    extra_costs_zar_cents integer not null default 0,
    status text not null default 'received' check (status in ('draft','received','voided')),
    void_reason text,
    note text
  );

  create table purchase_lines (${SHARED},
    purchase_id text not null,
    product_id text not null,
    packs integer not null default 0,
    pack_size integer not null,
    loose_units integer not null default 0,
    units integer not null check (units > 0),
    unit_cost_zar_cents integer not null,
    allocated_extra_zar_cents integer not null default 0,
    landed_unit_cost_usd_cents integer not null
  );
  create index idx_purchase_lines_purchase on purchase_lines (purchase_id);

  create table sales (${SHARED},
    receipt_no text not null unique,
    sold_at text not null,
    customer_id text,
    location_note text,
    kind text not null default 'sale' check (kind in ('sale','layby','credit')),
    status text not null check (status in ('completed','open','voided','refunded','partially_refunded','cancelled')),
    subtotal_cents integer not null,
    line_discount_cents integer not null default 0,
    cart_discount_cents integer not null default 0,
    total_cents integer not null,
    due_date text,
    void_reason text
  );
  create index idx_sales_sold_at on sales (sold_at);
  create index idx_sales_customer on sales (customer_id);

  create table sale_lines (${SHARED},
    sale_id text not null,
    product_id text not null,
    product_name text not null,
    qty integer not null check (qty > 0),
    unit_price_usd_cents integer not null,
    unit_cost_usd_cents integer not null,
    price_rule_id text,
    multibuy_discount_cents integer not null default 0,
    line_discount_cents integer not null default 0,
    line_total_cents integer not null
  );
  create index idx_sale_lines_sale on sale_lines (sale_id);
  create index idx_sale_lines_product on sale_lines (product_id);

  create table payments (${SHARED},
    sale_id text not null,
    paid_at text not null,
    method text not null check (method in ('cash','ecocash','card','bank_transfer','other')),
    amount_cents integer not null,
    tendered_cents integer,
    change_cents integer,
    reference text,
    kind text not null default 'payment' check (kind in ('payment','deposit','refund'))
  );
  create index idx_payments_sale on payments (sale_id);
  create index idx_payments_paid_at on payments (paid_at);

  create table refunds (${SHARED},
    sale_id text not null,
    refunded_at text not null,
    reason text not null,
    amount_cents integer not null,
    restock integer not null default 1
  );

  create table refund_lines (${SHARED},
    refund_id text not null,
    sale_line_id text not null,
    qty integer not null check (qty > 0),
    amount_cents integer not null
  );

  create table stock_movements (${SHARED},
    product_id text not null,
    occurred_at text not null,
    qty integer not null check (qty <> 0),
    type text not null check (type in ('opening','purchase','sale','refund','void',
      'adjust_count','damaged','expired','personal_use',
      'layby_reserve','layby_release','purchase_void')),
    unit_cost_usd_cents integer,
    ref_table text,
    ref_id text,
    reason text
  );
  create index idx_stock_movements_product on stock_movements (product_id, occurred_at);

  create table expenses (${SHARED},
    spent_on text not null,
    category text not null check (category in ('transport','data_airtime','packaging','stock_transport','other')),
    amount_usd_cents integer not null check (amount_usd_cents >= 0),
    method text,
    note text
  );

  create table cash_ups (${SHARED},
    business_date text not null,
    expected_cash_cents integer not null,
    counted_cash_cents integer not null,
    variance_cents integer not null,
    note text
  );

  -- Local-only tables (never synced) ---------------------------------------

  create table _outbox (
    id text primary key,
    "table" text not null,
    op text not null,
    row_id text not null,
    payload text not null,
    created_at text not null,
    attempts integer not null default 0,
    last_attempt_at text,
    last_error text,
    next_retry_at text,
    status text not null default 'pending'
  );
  create index idx_outbox_status on _outbox (status, created_at);

  create table _watermarks (
    "table" text primary key,
    value text
  );

  create table _device (
    id text primary key,
    receipt_prefix text not null,
    next_receipt_seq integer not null default 1,
    seed_imported_at text,
    created_at text not null
  );

  create table _sync_conflicts (
    id text primary key,
    "table" text not null,
    row_id text not null,
    local_payload text not null,
    remote_payload text not null,
    resolved_as text not null,
    created_at text not null
  );
  `,

  // v2 (Phase 1): where each sale line's cost snapshot came from. 'average' is the
  // weighted average from the ledger; 'list_estimate' is the supplier list cost at
  // the default rate (no counted or received stock yet); 'unknown' snapshots 0.
  // Reports use it to say how much of the profit figure is an estimate.
  `
  alter table sale_lines add column cost_source text not null default 'average'
    check (cost_source in ('average','list_estimate','unknown'));
  create index idx_refund_lines_sale_line on refund_lines (sale_line_id);
  create index idx_refunds_sale on refunds (sale_id);
  `,
  // v3 (Phase 4): when a lay-by was handed over or cancelled. A lay-by counts as a
  // sale on that day, not the day it was opened (ADR-016). Null for every other sale.
  `
  alter table sales add column closed_at text;
  create index idx_sales_kind_status on sales (kind, status);
  `,
  // v4 (Phase 5): receipt numbers stop being unique on the device. A pulled sale
  // with the same number as one of ours (a reinstalled phone that sold before
  // signing in) must still land, or the pull of every later sale stops with it.
  // Nothing is ever refused for a repeated number; nextReceiptSeq moves the
  // device past numbers it learns about (ADR-017). SQLite cannot drop a column
  // constraint, so the table is rebuilt.
  `
  alter table sales rename to sales_v3;
  create table sales (${SHARED},
    receipt_no text not null,
    sold_at text not null,
    customer_id text,
    location_note text,
    kind text not null default 'sale' check (kind in ('sale','layby','credit')),
    status text not null check (status in ('completed','open','voided','refunded','partially_refunded','cancelled')),
    subtotal_cents integer not null,
    line_discount_cents integer not null default 0,
    cart_discount_cents integer not null default 0,
    total_cents integer not null,
    due_date text,
    void_reason text,
    closed_at text
  );
  insert into sales (id, created_at, updated_at, deleted_at, device_id, receipt_no, sold_at,
    customer_id, location_note, kind, status, subtotal_cents, line_discount_cents,
    cart_discount_cents, total_cents, due_date, void_reason, closed_at)
  select id, created_at, updated_at, deleted_at, device_id, receipt_no, sold_at,
    customer_id, location_note, kind, status, subtotal_cents, line_discount_cents,
    cart_discount_cents, total_cents, due_date, void_reason, closed_at
  from sales_v3;
  drop table sales_v3;
  create index idx_sales_sold_at on sales (sold_at);
  create index idx_sales_customer on sales (customer_id);
  create index idx_sales_kind_status on sales (kind, status);
  create index idx_sales_receipt_no on sales (receipt_no);
  `,
  // v5 (Phase 5b): staff and roles (ADR-018). `staff` is the business's people
  // (owner, manager, supervisor), managed by the owner and synced to every device.
  // Every synced table gains `staff_id`: who wrote the row. PINs are never here:
  // each person's PIN hash stays in this device's SecureStore (rule 8).
  `
  create table staff (${SHARED},
    staff_id text,
    name text not null,
    role text not null check (role in ('owner','manager','supervisor')),
    email text,
    user_id text,
    is_active integer not null default 1
  );
  alter table settings add column staff_id text;
  alter table fx_rates add column staff_id text;
  alter table categories add column staff_id text;
  alter table products add column staff_id text;
  alter table price_rules add column staff_id text;
  alter table suppliers add column staff_id text;
  alter table customers add column staff_id text;
  alter table purchases add column staff_id text;
  alter table purchase_lines add column staff_id text;
  alter table sales add column staff_id text;
  alter table sale_lines add column staff_id text;
  alter table payments add column staff_id text;
  alter table refunds add column staff_id text;
  alter table refund_lines add column staff_id text;
  alter table stock_movements add column staff_id text;
  alter table expenses add column staff_id text;
  alter table cash_ups add column staff_id text;
  create index idx_sales_staff on sales (staff_id);
  `,
  // v6: product pictures (ADR-021). products.image_id is the picture's file name
  // ("<uuid>.jpg"), synced like any column; the bytes live in this device's
  // documents folder and in Supabase Storage. _image_uploads is this device's
  // queue of pictures taken here and not yet uploaded (never synced).
  `
  alter table products add column image_id text;
  create table _image_uploads (
    image_name text primary key,
    created_at text not null,
    attempts integer not null default 0,
    last_error text
  );
  `,
];
