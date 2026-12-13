/**
 * The tablet's local SQLite schema — a deliberately narrower mirror of the server
 * schema, scoped to what Phase 3 (sell screen, cart, tender, shifts) actually
 * touches (BRIEF §5.2's "full / scoped / never" sync rules). Hire, orders and
 * reservations are Phase 4/6 — adding their local tables is a plain additive
 * migration when that work starts, not a reason to build them now.
 *
 * Types: TEXT for UUIDs, enums and ISO8601 timestamps (they sort correctly as text
 * in UTC 'Z' form); INTEGER for cents and booleans (0/1) — no floats on money
 * anywhere, including here (CLAUDE.md rule 3).
 *
 * Migrations are applied in order and tracked via SQLite's own `PRAGMA user_version`
 * — no separate migrations table needed for a single incrementing integer.
 */

export const MIGRATIONS: readonly string[] = [
  // v1 — initial schema
  `
  create table stores (
    id text primary key,
    trading_name text not null,
    is_vat_registered integer not null default 0,
    vat_rate_bp integer not null default 0,
    address_line1 text, address_line2 text, city text, postal_code text,
    phone_mobile text, phone_landline text, email text, website text,
    receipt_footer text, registration_number text, vat_number text
  );

  create table devices (
    id text primary key,
    store_id text not null,
    device_code text not null,
    label text not null
  );

  create table staff (
    id text primary key,
    store_id text not null,
    full_name text not null,
    role text not null,
    pin_hash text,
    is_active integer not null default 1
  );

  create table settings (
    store_id text not null,
    key text not null,
    value text not null,
    primary key (store_id, key)
  );

  create table categories (
    id text primary key,
    store_id text not null,
    name text not null,
    sort_order integer not null default 0,
    is_active integer not null default 1
  );

  create table products (
    id text primary key,
    store_id text not null,
    category_id text,
    name text not null,
    is_sellable integer not null default 1,
    is_hireable integer not null default 1,
    tax_class text not null default 'standard',
    image_path text,
    is_pinned integer not null default 0,
    sort_order integer not null default 0,
    is_active integer not null default 1
  );
  create index idx_products_category on products (category_id);

  create table product_variants (
    id text primary key,
    store_id text not null,
    product_id text not null,
    sku text, size text, academic_level text, colour text, fabric text,
    sale_price_cents integer, hire_price_cents integer,
    deposit_cents integer, replacement_value_cents integer,
    reorder_point integer not null default 0,
    is_active integer not null default 1
  );
  create index idx_variants_product on product_variants (product_id);

  create table stock_levels (
    store_id text not null,
    variant_id text not null,
    qty_on_hand integer not null default 0,
    qty_on_hire integer not null default 0,
    qty_reserved integer not null default 0,
    updated_at text,
    primary key (store_id, variant_id)
  );

  create table customers (
    id text primary key,
    store_id text not null,
    full_name text not null,
    phone text not null,
    email text,
    id_number text
  );
  create index idx_customers_phone on customers (phone);

  create table shifts (
    id text primary key,
    store_id text not null,
    device_id text not null,
    opened_by_staff_id text not null,
    closed_by_staff_id text,
    status text not null default 'open',
    opening_float_cents integer not null,
    counted_cash_cents integer,
    expected_cash_cents integer,
    note text,
    opened_at text not null,
    closed_at text,
    recorded_at text not null
  );
  create index idx_shifts_device on shifts (device_id, status);

  create table cash_movements (
    id text primary key,
    store_id text not null,
    shift_id text not null,
    kind text not null,
    amount_cents integer not null,
    reason text not null,
    staff_id text,
    occurred_at text not null,
    recorded_at text not null
  );

  create table transactions (
    id text primary key,
    store_id text not null,
    device_id text not null,
    shift_id text,
    staff_id text not null,
    customer_id text,
    type text not null,
    device_reference text not null,
    server_invoice_no integer,
    reverses_transaction_id text,
    subtotal_cents integer not null default 0,
    discount_cents integer not null default 0,
    tax_cents integer not null default 0,
    deposit_total_cents integer not null default 0,
    total_cents integer not null default 0,
    approved_by_staff_id text,
    void_reason text,
    occurred_at text not null,
    recorded_at text not null
  );
  create index idx_transactions_shift on transactions (shift_id);

  create table transaction_lines (
    id text primary key,
    store_id text not null,
    transaction_id text not null,
    variant_id text,
    line_type text not null,
    fee_kind text,
    description text,
    qty integer not null,
    unit_price_cents integer not null,
    discount_cents integer not null default 0,
    tax_cents integer not null default 0,
    tax_class text not null default 'standard',
    sort_order integer not null default 0,
    recorded_at text not null
  );
  create index idx_txn_lines_txn on transaction_lines (transaction_id);

  create table payments (
    id text primary key,
    store_id text not null,
    transaction_id text not null,
    method text not null,
    direction text not null default 'in',
    amount_cents integer not null,
    tendered_cents integer,
    change_cents integer,
    external_reference text,
    occurred_at text not null,
    recorded_at text not null
  );
  create index idx_payments_txn on payments (transaction_id);

  create table stock_movements (
    id text primary key,
    store_id text not null,
    variant_id text not null,
    reason text not null,
    qty_delta integer not null,
    source_table text,
    source_id text,
    staff_id text,
    device_id text,
    note text,
    occurred_at text not null,
    recorded_at text not null
  );
  create index idx_stock_movements_variant on stock_movements (variant_id);

  create table parked_sales (
    id text primary key,
    store_id text not null,
    device_id text not null,
    staff_id text,
    label text,
    cart text not null,
    parked_at text not null
  );

  -- Local-only: never leaves the device, mirrors nothing server-side.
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
  create index idx_outbox_status on _outbox (status);

  create table _watermarks (
    "table" text primary key,
    watermark text not null
  );
  `,

  // v2 — audit_log, write-only from the tablet (push, never pulled — TABLE_SYNC_SCOPE
  // marks it "never"). Needed for the no-sale event and every manager-PIN override
  // (BRIEF §5.3: "every override writes an audit_log row").
  `
  create table audit_log (
    id text primary key,
    store_id text not null,
    actor_staff_id text,
    approver_staff_id text,
    device_id text,
    action text not null,
    entity_table text not null,
    entity_id text,
    reason text,
    occurred_at text not null,
    recorded_at text not null
  );
  `,

  // v3 — per-variant image path (server migration 20260827090000). Additive column
  // on an existing table; local schema stays a mirror of the server's shape.
  `
  alter table product_variants add column image_path text;
  `,

  // v4 — Phase 4 hire checkout. customers gets the three columns it was already
  // missing relative to the server table (institution_id/created_at/updated_at) —
  // sync's applyPulledRows() inserts pulled rows using whatever columns the server
  // actually returns, so a narrower local mirror breaks the very next pull of a
  // table that isn't push-only. hire_policies/damage_fee_tiers/hire_agreements/
  // hire_lines are all pulled too ("full"/"scoped" in packages/sync's
  // TABLE_SYNC_SCOPE), so they get full column parity with their server
  // counterparts from the start rather than a narrower "what Phase 3 touches"
  // mirror. deposit_ledger is push-only ("never" pulled) and stays narrower —
  // only what a hire checkout actually writes.
  `
  alter table customers add column institution_id text;
  alter table customers add column created_at text;
  alter table customers add column updated_at text;

  create table hire_policies (
    id text primary key,
    store_id text not null,
    effective_from text not null,
    hire_period_days integer not null,
    grace_period_days integer not null default 0,
    late_fee_cents_per_day integer not null,
    default_deposit_cents integer not null,
    created_by_staff_id text,
    note text,
    created_at text
  );

  create table damage_fee_tiers (
    id text primary key,
    store_id text not null,
    label text not null,
    condition text not null,
    basis text not null,
    amount_cents integer,
    percent_bp integer,
    sort_order integer not null default 0,
    is_active integer not null default 1,
    created_at text,
    updated_at text
  );

  create table hire_agreements (
    id text primary key,
    store_id text not null,
    transaction_id text not null,
    customer_id text not null,
    hire_policy_id text not null,
    hire_start text not null,
    due_date text not null,
    ceremony_date text,
    institution_id text,
    status text not null default 'active',
    closed_at text,
    created_at text,
    updated_at text
  );
  create index idx_hire_agreements_customer on hire_agreements (customer_id);

  create table hire_lines (
    id text primary key,
    store_id text not null,
    hire_agreement_id text not null,
    transaction_line_id text,
    variant_id text not null,
    qty_out integer not null,
    qty_returned integer not null default 0,
    qty_lost integer not null default 0,
    qty_damaged integer not null default 0,
    deposit_cents_per_unit integer not null,
    due_date text not null,
    created_at text,
    updated_at text
  );
  create index idx_hire_lines_agreement on hire_lines (hire_agreement_id);

  create table deposit_ledger (
    id text primary key,
    store_id text not null,
    hire_agreement_id text not null,
    hire_line_id text,
    event text not null,
    amount_cents integer not null,
    transaction_id text,
    staff_id text,
    occurred_at text not null,
    recorded_at text not null
  );
  `,

  // v5 — hire returns. Not in packages/sync's TABLE_SYNC_SCOPE (push-only via
  // the already-declared SyncTable union) — nothing needs to pull these back
  // down on a single-device deployment; the tablet that wrote them already has
  // them. hire_return_line_events is what packages/core's
  // projectHireLineOutstanding() replays against a synced hire_lines row to
  // read outstanding quantity correctly offline (see useHireLineLookup).
  `
  create table hire_returns (
    id text primary key,
    store_id text not null,
    hire_agreement_id text not null,
    transaction_id text,
    staff_id text not null,
    note text,
    occurred_at text not null,
    recorded_at text not null
  );
  create index idx_hire_returns_agreement on hire_returns (hire_agreement_id);

  create table hire_return_line_events (
    id text primary key,
    store_id text not null,
    hire_return_id text not null,
    hire_line_id text not null,
    qty integer not null,
    condition text not null,
    days_late integer not null default 0,
    late_fee_cents integer not null default 0,
    damage_fee_tier_id text,
    damage_fee_cents integer not null default 0,
    note text,
    recorded_at text not null
  );
  create index idx_hrle_line on hire_return_line_events (hire_line_id);

  alter table deposit_ledger add column hire_return_id text;
  `,

  // v6 — fixes a bug present since v1, not something new this migration adds.
  // applyPulledRows() (apps/pos/lib/sync/localStore.ts) builds its INSERT from
  // Object.keys() of whatever the server's select("*") returns — it does not
  // consult the local schema. Any pulled table whose local mirror was narrower
  // than its server counterpart throws "table X has no column named Y" on every
  // single pull, forever (the whole batch is one transaction, so it rolls back
  // and the watermark never advances — a permanently-repeating failure, not a
  // one-off). v4's comment already named this and fixed it for customers; this
  // migration finishes the job for every other table that's actually pulled
  // today (TABLE_SYNC_SCOPE scope "full"/"scoped") by bringing each one to full
  // column parity with its server table. hire_policies, damage_fee_tiers,
  // hire_agreements, hire_lines, transactions and payments were already correct
  // (built with parity from the start, or never had a mismatch) and need no
  // change here.
  `
  alter table stores add column legal_name text;
  alter table stores add column timezone text;
  alter table stores add column currency_code text;
  alter table stores add column is_active integer;
  alter table stores add column created_at text;
  alter table stores add column updated_at text;

  alter table devices add column auth_user_id text;
  alter table devices add column last_seen_at text;
  alter table devices add column last_sync_at text;
  alter table devices add column is_active integer;
  alter table devices add column created_at text;
  alter table devices add column updated_at text;

  alter table staff add column auth_user_id text;
  alter table staff add column created_at text;
  alter table staff add column updated_at text;

  alter table settings add column updated_at text;

  alter table categories add column parent_id text;
  alter table categories add column created_at text;
  alter table categories add column updated_at text;

  alter table products add column description text;
  alter table products add column created_at text;
  alter table products add column updated_at text;

  alter table product_variants add column institution_id text;
  alter table product_variants add column created_at text;
  alter table product_variants add column updated_at text;

  alter table stock_levels add column qty_available integer;

  alter table shifts add column approved_by_staff_id text;
  alter table shifts add column variance_cents integer;

  alter table transaction_lines add column line_total_cents integer;
  `,

  // v7 — reservations (ADR-003). Built with full column parity with the server
  // tables from day one (the v6 fix's own lesson), and both registered in
  // packages/sync's TABLE_SYNC_SCOPE as "scoped" + apps/pos's CURSOR_COLUMN —
  // they existed in the SyncTable push-allowed union already but were never
  // wired up to actually pull. No deposit/money column on either table:
  // a reservation is purely a stock hold (reservation_hold/reservation_release
  // movements against stock_levels.qty_reserved, already handled by
  // packages/core's projectStockLevel) — money only enters once it converts
  // into a real sale or hire.
  `
  create table reservations (
    id text primary key,
    store_id text not null,
    customer_id text not null,
    status text not null default 'active',
    collection_date text not null,
    expires_at text not null,
    staff_id text,
    converted_transaction_id text,
    note text,
    created_at text not null,
    updated_at text not null
  );
  create index idx_reservations_customer on reservations (customer_id);

  create table reservation_lines (
    id text primary key,
    store_id text not null,
    reservation_id text not null,
    variant_id text not null,
    qty integer not null,
    created_at text not null
  );
  create index idx_reservation_lines_reservation on reservation_lines (reservation_id);
  `,

  // v8 — orders (Phase 6: custom manufacture, courier delivery, institution
  // bulk). Full column parity with the server tables from day one, same as
  // reservations. deposit_paid_cents/balance_due_cents are server-trigger-
  // derived from account_payments — never locally UPDATEd directly, projected
  // instead via packages/core's projectOrderDepositPaid (same shape as
  // projectHireLineOutstanding for hire_lines).
  `
  create table orders (
    id text primary key,
    store_id text not null,
    customer_id text,
    institution_id text,
    type text not null,
    status text not null default 'quoted',
    reference text not null,
    quote_total_cents integer not null default 0,
    deposit_pct_bp integer,
    deposit_paid_cents integer not null default 0,
    balance_due_cents integer,
    payment_terms_days integer,
    promised_date text,
    staff_id text,
    created_at text not null,
    updated_at text not null
  );
  create index idx_orders_customer on orders (customer_id);
  create index idx_orders_institution on orders (institution_id);

  create table order_lines (
    id text primary key,
    store_id text not null,
    order_id text not null,
    variant_id text,
    description text,
    qty integer not null,
    unit_price_cents integer not null,
    line_total_cents integer,
    created_at text not null,
    updated_at text
  );
  create index idx_order_lines_order on order_lines (order_id);

  create table deliveries (
    id text primary key,
    store_id text not null,
    order_id text not null,
    provider text not null,
    status text not null default 'pending',
    fee_cents integer not null,
    destination_address text not null,
    tracking_reference text,
    booked_at text,
    delivered_at text,
    created_at text not null,
    updated_at text
  );
  create index idx_deliveries_order on deliveries (order_id);

  create table account_payments (
    id text primary key,
    store_id text not null,
    order_id text not null,
    transaction_id text,
    amount_cents integer not null,
    method text not null,
    external_reference text,
    staff_id text,
    occurred_at text not null,
    recorded_at text not null
  );
  create index idx_account_payments_order on account_payments (order_id);
  `,

  // v9 — institutions. Needed to pick one for an institution_bulk order
  // (orders_institution_ck requires it) — a short admin-managed reference
  // list, "full" sync scope like products/categories/staff, not pushed from
  // the tablet.
  `
  create table institutions (
    id text primary key,
    store_id text not null,
    name text not null,
    contact_name text,
    contact_phone text,
    contact_email text,
    billing_address text,
    vat_number text,
    payment_terms_days integer not null default 30,
    is_active integer not null default 1,
    created_at text not null,
    updated_at text not null
  );
  `,

  // v10 — pooled hire deposit (ADR-011). A hire agreement is charged one flat
  // deposit regardless of item count; deposit_ledger never syncs down
  // (TABLE_SYNC_SCOPE "never"), so the running "how much of the flat deposit
  // is still available" balance is tracked here instead — server-trigger-
  // derived from deposit_ledger, same shape as hire_lines' own qty_returned/
  // qty_lost/qty_damaged, never written by this device directly.
  `
  alter table hire_agreements add column deposit_remaining_cents integer not null default 0;
  `,

  // v11 — per-variant free-text `type` (server migration 20260901140000).
  // Additive and nullable, so nothing already on a tablet needs backfilling.
  // Added here rather than in v1's create-table: every tablet in the field is
  // long past v1, so a column declared there would never reach them.
  `
  alter table product_variants add column type text;
  `,

  // v12 — price_lists / price_list_items.
  //
  // These have been in TABLE_SYNC_SCOPE as "full" since the schema was
  // written, with no local table to land in — so every sync cycle threw twice
  // and, because each table's pull is separately trapped, said nothing beyond
  // a permanent warning badge. Adding the tables both fixes that and gives the
  // counter the per-branch prices it now needs (ADR-016).
  //
  // Column shapes mirror the server exactly: applyPulledRows writes rows in
  // their server form, and a mismatch here is the same class of bug.
  `
  create table price_lists (
    id text primary key,
    store_id text not null,
    name text not null,
    institution_id text,
    effective_from text not null,
    effective_to text,
    is_active integer not null default 1,
    created_at text,
    updated_at text
  );

  create table price_list_items (
    id text primary key,
    store_id text not null,
    price_list_id text not null,
    variant_id text not null,
    sale_price_cents integer,
    hire_price_cents integer,
    deposit_cents integer,
    created_at text,
    updated_at text
  );

  create index price_list_items_lookup on price_list_items (price_list_id, variant_id);
  `,

  // v13 — the catalogue restructure (server migrations 202609021700xx-1800xx).
  //
  // Two halves, and the first one is not optional: `store_id` became nullable
  // on institutions, price_lists and price_list_items, where NULL means "shared
  // by every branch". Locally those columns are `not null`, so every shared row
  // — which is all 40 institutions and both group price lists — would be
  // rejected on insert. Each table's pull is separately trapped (see v12), so
  // the tablet would not crash; it would just quietly never see a university or
  // a negotiated price, behind a permanent sync warning.
  //
  // SQLite cannot drop a NOT NULL constraint in place, so these three are
  // rebuilt. Data is copied first, which matters: a tablet mid-season has
  // prices in these tables and a drop-and-recreate would lose them until the
  // next full pull, which may be days away on a bad connection.
  `
  create table institutions_new (
    id text primary key,
    store_id text,
    name text not null,
    short_name text,
    type text,
    price_group_id text,
    is_custom integer not null default 0,
    notes text,
    contact_name text,
    contact_phone text,
    contact_email text,
    billing_address text,
    vat_number text,
    payment_terms_days integer not null default 30,
    is_active integer not null default 1,
    created_at text not null,
    updated_at text not null
  );
  insert into institutions_new
    (id, store_id, name, contact_name, contact_phone, contact_email,
     billing_address, vat_number, payment_terms_days, is_active, created_at, updated_at)
  select id, store_id, name, contact_name, contact_phone, contact_email,
     billing_address, vat_number, payment_terms_days, is_active, created_at, updated_at
  from institutions;
  drop table institutions;
  alter table institutions_new rename to institutions;

  create table price_lists_new (
    id text primary key,
    store_id text,
    name text not null,
    institution_id text,
    effective_from text not null,
    effective_to text,
    is_active integer not null default 1,
    created_at text,
    updated_at text
  );
  insert into price_lists_new select id, store_id, name, institution_id,
    effective_from, effective_to, is_active, created_at, updated_at from price_lists;
  drop table price_lists;
  alter table price_lists_new rename to price_lists;

  create table price_list_items_new (
    id text primary key,
    store_id text,
    price_list_id text not null,
    variant_id text not null,
    sale_price_cents integer,
    hire_price_cents integer,
    deposit_cents integer,
    created_at text,
    updated_at text
  );
  insert into price_list_items_new select id, store_id, price_list_id, variant_id,
    sale_price_cents, hire_price_cents, deposit_cents, created_at, updated_at from price_list_items;
  drop table price_list_items;
  alter table price_list_items_new rename to price_list_items;

  create index price_list_items_lookup on price_list_items (price_list_id, variant_id);

  create table institution_price_groups (
    id text primary key,
    code text not null,
    name text not null,
    description text,
    is_active integer not null default 1,
    created_at text,
    updated_at text
  );

  create table price_list_scopes (
    id text primary key,
    price_list_id text not null,
    scope_type text not null,
    scope_id text,
    created_at text
  );
  create index price_list_scopes_lookup on price_list_scopes (price_list_id);

  create table price_list_item_tiers (
    id text primary key,
    price_list_item_id text not null,
    min_qty integer not null,
    sale_price_cents integer,
    created_at text,
    updated_at text
  );
  create index price_list_item_tiers_lookup on price_list_item_tiers (price_list_item_id);

  create table faculties (
    id text primary key,
    institution_id text not null,
    name text not null,
    colour_name text,
    colour_hex text,
    notes text,
    is_active integer not null default 1,
    created_at text,
    updated_at text
  );
  create index faculties_institution on faculties (institution_id);

  create table institution_regalia_specs (
    id text primary key,
    institution_id text not null,
    academic_level text,
    garment_type text,
    qualification_code text,
    spec_text text not null,
    colour_codes text,
    source text,
    created_at text,
    updated_at text
  );
  create index regalia_specs_lookup on institution_regalia_specs (institution_id);

  alter table product_variants add column garment_type text;
  alter table product_variants add column hood_style text;
  alter table product_variants add column trim text;
  alter table product_variants add column faculty_id text;
  alter table product_variants add column is_made_to_order integer not null default 0;
  alter table product_variants add column is_stock_tracked integer not null default 1;
  `,

  // v14 — device-local preferences.
  //
  // Small things that belong to this tablet and must never leave it: which
  // institutions this counter picked most recently, and anything of that shape
  // later. `settings` is the wrong home twice over — it is keyed
  // (store_id, key) so a device-scoped row has no natural store to sit under,
  // and it syncs at "full" scope, so the next pull would clobber whatever was
  // written and one shop's habits would reorder another's list.
  //
  // Deliberately absent from TABLE_SYNC_SCOPE: nothing pulls it and nothing
  // pushes it.
  `
  create table device_prefs (
    key text primary key,
    value text not null,
    updated_at text
  );
  `,

  // v15 — where the graduate studied, on the line.
  //
  // The server gained these capture columns in Phase 1 and nothing wrote them,
  // so no sale recorded which institution it was for and per-institution
  // reporting had no source. The till now writes it, which means the local
  // tables need the column too: writeLocal builds its INSERT from the payload's
  // keys, so a column the server has and SQLite does not fails the whole atomic
  // batch — and that batch is the sale. Without this, no sale could complete.
  `
  alter table transaction_lines add column institution_id text;
  alter table order_lines add column institution_id text;
  `,

  // v16 — the faculty and the colour it was made in, captured on the line.
  //
  // resolved_colour is a snapshot, not a lookup. If the office later corrects
  // what colour a faculty is, a gown already sold must keep saying what it was
  // actually made in — otherwise last season's receipts quietly rewrite
  // themselves and a return cannot be checked against what went out.
  //
  // Added here for the same reason as v15: writeLocal builds its INSERT from
  // the payload's keys, so a column the payload carries and SQLite lacks fails
  // the batch that is the sale.
  `
  alter table transaction_lines add column faculty_id text;
  alter table transaction_lines add column resolved_colour text;
  alter table order_lines add column faculty_id text;
  alter table order_lines add column resolved_colour text;
  `,

  // v17 — the catalogue is shared across branches (server migration
  // 20260902200000), so its store_id is nullable, where NULL means every shop.
  //
  // Same shape of break as v13's: these columns are `not null` here, and every
  // catalogue row on the server is now NULL, so a tablet would reject the lot
  // on insert. Each table's pull is separately trapped, so nothing would crash
  // — the sell screen would simply be empty behind a sync warning, which is the
  // hardest kind of failure to diagnose from a shop floor.
  //
  // Rebuilt rather than altered because SQLite cannot drop NOT NULL in place.
  // Rows are copied first: a tablet mid-season has its whole catalogue here and
  // the next full pull may be a day away on a bad line.
  //
  // Stock is deliberately untouched. stock_levels stays keyed
  // (store_id, variant_id): one shared gown, a separate count per shop.
  `
  create table categories_new (
    id text primary key,
    store_id text,
    name text not null,
    sort_order integer not null default 0,
    is_active integer not null default 1,
    parent_id text,
    created_at text,
    updated_at text
  );
  insert into categories_new select id, store_id, name, sort_order, is_active, parent_id, created_at, updated_at from categories;
  drop table categories;
  alter table categories_new rename to categories;

  create table products_new (
    id text primary key,
    store_id text,
    category_id text,
    name text not null,
    is_sellable integer not null default 1,
    is_hireable integer not null default 1,
    tax_class text not null default 'standard',
    image_path text,
    is_pinned integer not null default 0,
    sort_order integer not null default 0,
    is_active integer not null default 1,
    description text,
    created_at text,
    updated_at text
  );
  insert into products_new select id, store_id, category_id, name, is_sellable, is_hireable,
    tax_class, image_path, is_pinned, sort_order, is_active, description, created_at, updated_at from products;
  drop table products;
  alter table products_new rename to products;

  create table product_variants_new (
    id text primary key,
    store_id text,
    product_id text not null,
    sku text,
    size text,
    academic_level text,
    colour text,
    fabric text,
    sale_price_cents integer,
    hire_price_cents integer,
    deposit_cents integer,
    replacement_value_cents integer,
    reorder_point integer not null default 0,
    is_active integer not null default 1,
    image_path text,
    institution_id text,
    created_at text,
    updated_at text,
    type text,
    garment_type text,
    hood_style text,
    trim text,
    faculty_id text,
    is_made_to_order integer not null default 0,
    is_stock_tracked integer not null default 1
  );
  insert into product_variants_new select id, store_id, product_id, sku, size, academic_level,
    colour, fabric, sale_price_cents, hire_price_cents, deposit_cents, replacement_value_cents,
    reorder_point, is_active, image_path, institution_id, created_at, updated_at, type,
    garment_type, hood_style, trim, faculty_id, is_made_to_order, is_stock_tracked from product_variants;
  drop table product_variants;
  alter table product_variants_new rename to product_variants;

  create index idx_variants_product on product_variants (product_id);
  `,

  // v18 — price_list_scopes.updated_at (server migration 20260902210000).
  //
  // The sync engine pulls each table ordered by a cursor column, defaulting to
  // updated_at. This table only had created_at, so the pull asked for a column
  // that does not exist and failed every cycle — silently, because each table's
  // pull is separately trapped. Scopes never arrived, so every price list read
  // as "applies to everyone" and group rates were never charged.
  //
  // applyPulledRows filters to the columns this build has, so without this the
  // column would simply be dropped on the way in.
  `
  alter table price_list_scopes add column updated_at text;
  `,

  // v19 — columns the tablet writes, or could write, that the local tables lack.
  //
  // writeLocal builds its INSERT from the payload's keys, so a column the server
  // has and SQLite does not takes down the whole statement — and that statement
  // is the sale. A discounted sale crashed with "table audit_log has no column
  // named after_value" before anything committed, which means the discount path
  // has never worked on a real device since it shipped.
  //
  // The rest are not written today, but each is a column the server has on a
  // table this device pushes, so any of them is one commit away from the same
  // crash. Found by diffing the server's columns against these tables rather
  // than fixing only the one that was reported. All nullable, all additive.
  //
  // jsonb lands as text here: toSqliteValue stringifies anything object-shaped,
  // and the server parses it back on the way in.
  `
  alter table audit_log add column before_value text;
  alter table audit_log add column after_value text;

  alter table cash_movements add column approved_by_staff_id text;

  alter table deposit_ledger add column approved_by_staff_id text;
  alter table deposit_ledger add column note text;

  alter table transaction_lines add column academic_level text;
  alter table transaction_lines add column custom_institution_name text;

  alter table order_lines add column academic_level text;
  alter table order_lines add column custom_institution_name text;

  alter table parked_sales add column created_at text;
  alter table parked_sales add column updated_at text;
  `,

  // v20 — the branch logo that heads a receipt.
  //
  // Stored as a data URI on the branch row so a receipt prints it with the
  // network off (CLAUDE.md rule 10). applyPulledRows filters to the columns
  // this build has, so without the column the logo would be dropped on the way
  // in and every receipt would quietly fall back to the trading name alone.
  `
  alter table stores add column logo_data_uri text;
  `,

  // v21 — a delivery can belong to a sale, not only to an order.
  //
  // Mirrors server migration 20260911090000. order_id and destination_address
  // both stop being required: the delivery now hangs off whichever thing was
  // sold, and at the till the address may not be known yet.
  //
  // A table rebuild rather than an ALTER, because SQLite cannot drop NOT NULL
  // in place. Rows are copied across, which is safe here — deliveries are
  // pulled, and the tablet has at most a handful.
  `
  alter table deliveries rename to deliveries_v20;

  create table deliveries (
    id text primary key,
    store_id text not null,
    order_id text,
    transaction_id text,
    provider text not null,
    status text not null default 'pending',
    fee_cents integer not null,
    destination_address text,
    tracking_reference text,
    booked_at text,
    delivered_at text,
    created_at text not null,
    updated_at text
  );

  insert into deliveries (id, store_id, order_id, transaction_id, provider, status, fee_cents,
                          destination_address, tracking_reference, booked_at, delivered_at,
                          created_at, updated_at)
  select id, store_id, order_id, null, provider, status, fee_cents,
         destination_address, tracking_reference, booked_at, delivered_at,
         created_at, updated_at
  from deliveries_v20;

  drop table deliveries_v20;

  create index idx_deliveries_order on deliveries (order_id);
  create index idx_deliveries_transaction on deliveries (transaction_id);
  `,

  // v22 — a quotation can carry a discount (server migration 20260919090000).
  //
  // Delivery needs no column here either: deliveries already hangs off an
  // order locally, and its fee_cents is where that figure lives.
  `
  alter table orders add column discount_cents integer not null default 0;
  `,

  // v23 — an account payment belongs to a till session (server 20260919100000).
  //
  // Cash taken against an order was invisible to the shift cash-up, so the
  // drawer read over by whatever had been paid. Null for anything recorded in
  // the portal, which has no shift behind it.
  `
  alter table account_payments add column shift_id text;
  create index idx_account_payments_shift on account_payments (shift_id);
  `,

  // v24 — lay-buy terms per branch (server migration 20260919110000).
  //
  // Pulled, not pushed: a manager sets the terms in the portal. Insert-only
  // like hire_policies, so a lay-buy already running keeps what it agreed to.
  // minimum_deposit_cents is nullable because "no minimum set" and "the
  // minimum is zero" are different facts.
  `
  create table lay_buy_policies (
    id text primary key,
    store_id text not null,
    effective_from text not null,
    term_days integer not null,
    minimum_deposit_cents integer,
    created_by_staff_id text,
    note text,
    created_at text
  );
  create index idx_lay_buy_policies_store on lay_buy_policies (store_id, effective_from);
  `,

  // v25 — the sale a collected lay-buy became (server 20260920090000).
  `
  alter table orders add column collected_transaction_id text;
  `,

  // v26 — where a customer pays a branch (server migration 20260921090000).
  //
  // Held locally because a quotation is often produced on a tablet with the
  // network down, and one that cannot say where to pay is one the customer
  // cannot act on. account_type is nullable and means the branch never stated
  // one — it is not a "Cheque" default.
  `
  create table bank_accounts (
    id text primary key,
    store_id text not null,
    bank_name text not null,
    account_name text not null,
    account_number text not null,
    branch_code text not null,
    account_type text,
    sort_order integer not null default 0,
    is_active integer not null default 1,
    created_at text,
    updated_at text
  );
  create index idx_bank_accounts_store on bank_accounts (store_id, sort_order);
  `,
];
