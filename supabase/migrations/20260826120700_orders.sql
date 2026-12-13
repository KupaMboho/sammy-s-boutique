-- EBC Gowns POS — orders: custom manufacture, courier delivery, institution bulk.
--
-- OQ16: confirmed orders accept oversell and surface on Exceptions (unlike
-- reservations, which hold stock — see ADR-003). OQ14: institution invoicing needs
-- 30-day terms and statement generation; deliberately kept to that and no more —
-- no credit limit, no dunning/collections automation (DECISIONS.md pushback).

create table public.orders (
  id                   uuid primary key default ebc.uuid_v7(),
  store_id             uuid not null references public.stores(id) on delete restrict,
  customer_id          uuid references public.customers(id) on delete restrict,
  institution_id       uuid references public.institutions(id) on delete restrict,
  type                 ebc.order_type not null,
  status               ebc.order_status not null default 'quoted',
  reference            text not null,
  quote_total_cents    bigint  not null default 0,
  deposit_pct_bp       integer,             -- OQ15: custom-order deposit is % of quote
  deposit_paid_cents   bigint  not null default 0,
  balance_due_cents    bigint  generated always as (quote_total_cents - deposit_paid_cents) stored,
  payment_terms_days   integer,             -- copied from institutions.payment_terms_days at creation
  promised_date        date,
  staff_id             uuid references public.staff(id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint orders_reference_uq unique (store_id, reference),
  constraint orders_quote_ck   check (quote_total_cents >= 0),
  constraint orders_deposit_ck check (deposit_paid_cents >= 0),
  constraint orders_pct_ck     check (deposit_pct_bp is null or deposit_pct_bp between 0 and 10000),
  constraint orders_institution_ck check (type <> 'institution_bulk' or institution_id is not null)
);
select ebc.apply_store_rls('orders');
create trigger orders_touch before update on public.orders
  for each row execute function ebc.touch_updated_at();
create index orders_status_idx      on public.orders (store_id, status) where status not in ('completed', 'cancelled');
create index orders_institution_idx on public.orders (store_id, institution_id) where institution_id is not null;
create index orders_customer_idx    on public.orders (store_id, customer_id) where customer_id is not null;

create table public.order_lines (
  id                uuid primary key default ebc.uuid_v7(),
  store_id          uuid not null references public.stores(id) on delete restrict,
  order_id          uuid not null references public.orders(id) on delete cascade,
  variant_id        uuid references public.product_variants(id) on delete restrict,
  description       text,
  qty               integer not null,
  unit_price_cents  bigint  not null,
  line_total_cents  bigint generated always as (qty * unit_price_cents) stored,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint order_lines_qty_ck   check (qty > 0),
  constraint order_lines_price_ck check (unit_price_cents >= 0),
  constraint order_lines_desc_ck  check (variant_id is not null or description is not null)
);
select ebc.apply_store_rls('order_lines');
create trigger order_lines_touch before update on public.order_lines
  for each row execute function ebc.touch_updated_at();
create index order_lines_order_idx on public.order_lines (order_id);

-- Append-only settlement of an order's balance — deposits and later payments
-- alike, so "deposit paid" is never a value the client overwrites in place.
create table public.account_payments (
  id                 uuid primary key default ebc.uuid_v7(),
  store_id           uuid not null references public.stores(id) on delete restrict,
  order_id           uuid not null references public.orders(id) on delete restrict,
  transaction_id     uuid references public.transactions(id) on delete restrict,
  amount_cents       bigint not null,
  method             ebc.payment_method not null,
  external_reference text,
  staff_id           uuid references public.staff(id) on delete set null,
  occurred_at        timestamptz not null,
  recorded_at        timestamptz not null default now(),
  constraint account_payments_amount_ck check (amount_cents > 0)
);
select ebc.apply_store_rls('account_payments', p_immutable => true);
create index account_payments_order_idx on public.account_payments (order_id, occurred_at);

create or replace function ebc.apply_account_payment()
returns trigger
language plpgsql
security definer
set search_path = public, ebc
as $$
begin
  update public.orders
  set deposit_paid_cents = deposit_paid_cents + new.amount_cents
  where id = new.order_id;
  return null;
end;
$$;

create trigger account_payments_apply
  after insert on public.account_payments
  for each row execute function ebc.apply_account_payment();

-- Courier/delivery orders (OQ13): minimum fee R110, varies by destination.
-- No default fee is seeded — the amount is set per order, per rule 2.
create table public.deliveries (
  id                 uuid primary key default ebc.uuid_v7(),
  store_id           uuid not null references public.stores(id) on delete restrict,
  order_id           uuid not null references public.orders(id) on delete restrict,
  provider           ebc.delivery_provider not null,
  status             ebc.delivery_status not null default 'pending',
  fee_cents          bigint not null,
  destination_address text not null,
  tracking_reference text,
  booked_at          timestamptz,
  delivered_at       timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint deliveries_fee_ck check (fee_cents >= 11000)   -- OQ13: R110.00 minimum
);
select ebc.apply_store_rls('deliveries');
create trigger deliveries_touch before update on public.deliveries
  for each row execute function ebc.touch_updated_at();
create index deliveries_order_idx on public.deliveries (order_id);

-- Per-institution statement, generated on demand from account_payments/orders
-- rather than a stored ledger — there is nothing to derive-vs-mutate here since
-- nothing is written except through the append-only tables above.
create view public.institution_statements
with (security_invoker = true)
as
select
  o.store_id,
  o.institution_id,
  o.id                as order_id,
  o.reference,
  o.status,
  o.quote_total_cents,
  o.deposit_paid_cents,
  o.balance_due_cents,
  o.payment_terms_days,
  o.created_at         as invoiced_at,
  (o.created_at + make_interval(days => coalesce(o.payment_terms_days, 30))) as due_at
from public.orders o
where o.institution_id is not null;
