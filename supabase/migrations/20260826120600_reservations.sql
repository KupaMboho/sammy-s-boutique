-- EBC Gowns POS — reservations. In scope per DECISIONS.md ADR-003: a walk-in customer
-- reserves a gown for later collection. Unlike bulk/custom orders (which accept oversell
-- per OQ16), a reservation's whole purpose is guaranteeing a specific gown on a specific
-- date, so it holds stock via the same reservation_hold/reservation_release stock_movements
-- wired up in 20260826120300_inventory.sql. It is a soft hold, not a hard block: a cashier
-- facing a walk-in with cash can still sell, and the conflict surfaces on Exceptions.

create table public.reservations (
  id                  uuid primary key default ebc.uuid_v7(),
  store_id            uuid not null references public.stores(id) on delete restrict,
  customer_id         uuid not null references public.customers(id) on delete restrict,
  status              ebc.reservation_status not null default 'active',
  collection_date     date not null,
  expires_at          timestamptz not null,
  staff_id            uuid references public.staff(id) on delete set null,
  converted_transaction_id uuid references public.transactions(id) on delete set null,
  note                text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint reservations_converted_ck check (
    (status = 'converted') = (converted_transaction_id is not null)
  )
);
select ebc.apply_store_rls('reservations');
create trigger reservations_touch before update on public.reservations
  for each row execute function ebc.touch_updated_at();
create index reservations_collection_idx on public.reservations (store_id, collection_date) where status = 'active';
create index reservations_expiry_idx     on public.reservations (store_id, expires_at) where status = 'active';
create index reservations_customer_idx   on public.reservations (store_id, customer_id);

create table public.reservation_lines (
  id               uuid primary key default ebc.uuid_v7(),
  store_id         uuid not null references public.stores(id) on delete restrict,
  reservation_id   uuid not null references public.reservations(id) on delete cascade,
  variant_id       uuid not null references public.product_variants(id) on delete restrict,
  qty              integer not null,
  created_at       timestamptz not null default now(),
  constraint reservation_lines_qty_ck check (qty > 0)
);
select ebc.apply_store_rls('reservation_lines');
create index reservation_lines_reservation_idx on public.reservation_lines (reservation_id);
create index reservation_lines_variant_idx     on public.reservation_lines (store_id, variant_id);

-- A reservation's active/expired/cancelled/converted transition is a state
-- change on the reservation row itself (there's no separate money or stock fact
-- to append beyond the hold/release movements written by application code
-- alongside each transition) — status here follows the same pattern as
-- hire_agreements.status: a state machine, not a financial ledger entry.
