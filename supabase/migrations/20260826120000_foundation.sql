-- EBC Gowns POS — foundation: schema, UUIDv7, enums, RLS helpers, immutability guard.
-- No seed data anywhere in this file or any migration (CLAUDE.md rule 1).

create schema if not exists ebc;

-- ---------------------------------------------------------------------------
-- UUIDv7. Postgres 17 has no native uuidv7() (that lands in PG18). IDs are
-- client-generated on the tablet (CLAUDE.md rule 8); this exists so server-side
-- inserts keep the same index locality rather than falling back to random v4.
-- ---------------------------------------------------------------------------
create or replace function ebc.uuid_v7()
returns uuid
language plpgsql
volatile
as $$
declare
  v_ts_ms   bigint  := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  v_bytes   bytea   := gen_random_bytes(10);
begin
  -- 48-bit big-endian millisecond timestamp || version 7 || 62 bits of randomness
  return encode(
    set_bit(
      set_bit(
        substring(int8send(v_ts_ms) from 3 for 6) || v_bytes,
        52, 1),                 -- version nibble -> 0111
      53, 1)
  , 'hex')::uuid;
end;
$$;

comment on function ebc.uuid_v7() is
  'Time-ordered UUIDv7. Server-side default only; tablets generate their own IDs offline.';

-- ---------------------------------------------------------------------------
-- Auth helpers. The tablet authenticates once as a long-lived device account;
-- individual cashiers then unlock with a PIN verified locally so it works
-- offline (BRIEF §5.3). store_id and role live in the JWT's app_metadata.
-- ---------------------------------------------------------------------------
create or replace function ebc.auth_store_id()
returns uuid
language sql
stable
as $$
  select nullif(
    coalesce(
      current_setting('request.jwt.claims', true)::jsonb -> 'app_metadata' ->> 'store_id',
      ''
    ), ''
  )::uuid;
$$;

create or replace function ebc.auth_role()
returns text
language sql
stable
as $$
  select coalesce(
    current_setting('request.jwt.claims', true)::jsonb -> 'app_metadata' ->> 'role',
    'none'
  );
$$;

-- ---------------------------------------------------------------------------
-- Immutability guard. RLS alone is not enough: service_role carries BYPASSRLS,
-- so a policy-only approach would leave append-only tables editable from any
-- server-side context. This trigger refuses the write regardless of role
-- (CLAUDE.md rule 5 — corrections are compensating events, never edits).
-- ---------------------------------------------------------------------------
create or replace function ebc.forbid_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception
    '% is append-only: % is not permitted. Write a compensating event instead.',
    tg_table_name, tg_op
    using errcode = 'restrict_violation';
end;
$$;

-- ---------------------------------------------------------------------------
-- Standard policy set. Every table is scoped by store_id (CLAUDE.md rule 6/7).
-- p_immutable tables get SELECT + INSERT only, and an UPDATE/DELETE trigger
-- guard on top.
-- ---------------------------------------------------------------------------
create or replace function ebc.apply_store_rls(
  p_table     text,
  p_immutable boolean default false
)
returns void
language plpgsql
as $$
begin
  execute format('alter table public.%I enable row level security', p_table);

  execute format($f$
    create policy %I on public.%I for select to authenticated
    using (store_id = ebc.auth_store_id())
  $f$, p_table || '_select', p_table);

  execute format($f$
    create policy %I on public.%I for insert to authenticated
    with check (store_id = ebc.auth_store_id())
  $f$, p_table || '_insert', p_table);

  if p_immutable then
    execute format($f$
      create trigger %I before update or delete on public.%I
      for each row execute function ebc.forbid_mutation()
    $f$, p_table || '_immutable', p_table);
  else
    execute format($f$
      create policy %I on public.%I for update to authenticated
      using (store_id = ebc.auth_store_id())
      with check (store_id = ebc.auth_store_id())
    $f$, p_table || '_update', p_table);

    execute format($f$
      create policy %I on public.%I for delete to authenticated
      using (store_id = ebc.auth_store_id())
    $f$, p_table || '_delete', p_table);
  end if;
end;
$$;

-- Touch trigger for the handful of genuinely mutable reference tables.
create or replace function ebc.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type ebc.staff_role         as enum ('owner', 'manager', 'cashier');
create type ebc.tax_class          as enum ('standard', 'zero_rated', 'exempt');

-- cleaning_in/cleaning_out retained but unused: B15 says returns are immediately
-- re-hireable. Kept per OQ17 — the cost of an unused enum label is near zero.
create type ebc.stock_reason       as enum (
  'received', 'sold', 'sale_return', 'hire_out', 'hire_return',
  'cleaning_in', 'cleaning_out', 'adjustment', 'write_off', 'stocktake',
  'reservation_hold', 'reservation_release', 'void_reversal'
);

create type ebc.txn_type           as enum ('sale', 'hire', 'mixed', 'return', 'refund', 'void');
create type ebc.txn_status         as enum ('parked', 'completed', 'voided');
create type ebc.line_type          as enum ('sale', 'hire', 'deposit', 'fee', 'delivery');

-- 'card machine' removed per OQ12 — it was the same tender as 'card'.
create type ebc.payment_method     as enum ('cash', 'card', 'eft', 'deposit_applied', 'account');
create type ebc.payment_direction  as enum ('in', 'out');

create type ebc.hire_status        as enum (
  'active', 'partially_returned', 'returned', 'overdue', 'written_off'
);
create type ebc.item_condition     as enum ('ok', 'damaged', 'lost');
create type ebc.deposit_event      as enum ('held', 'refunded', 'forfeited', 'applied_to_fee');
create type ebc.fee_kind           as enum ('late', 'damage', 'loss', 'delivery');
create type ebc.damage_basis       as enum ('fixed_cents', 'pct_of_deposit', 'pct_of_replacement');

create type ebc.order_type         as enum ('custom_manufacture', 'courier_delivery', 'institution_bulk');
create type ebc.order_status       as enum (
  'quoted', 'confirmed', 'in_production', 'ready',
  'collected', 'dispatched', 'completed', 'cancelled'
);
create type ebc.delivery_provider  as enum ('pep_paxi', 'aramex', 'courier_guy', 'own_delivery');
create type ebc.delivery_status    as enum ('pending', 'booked', 'in_transit', 'delivered', 'failed');

create type ebc.reservation_status as enum ('active', 'converted', 'cancelled', 'expired');
create type ebc.shift_status       as enum ('open', 'closed');
create type ebc.cash_movement_kind as enum ('pickup', 'payout', 'petty_cash');
create type ebc.stocktake_status   as enum ('draft', 'counted', 'approved', 'cancelled');
