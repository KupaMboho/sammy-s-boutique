-- EBC Gowns POS — inventory: append-only movement ledger, derived levels, stocktakes.
--
-- CLAUDE.md rule 4: stock is an append-only ledger. Nothing here lets a client write
-- a quantity. Levels are derived by trigger from stock_movements and are SELECT-only
-- to every application role.

-- ---------------------------------------------------------------------------
-- stock_movements. Immutable facts that merge without conflict (BRIEF §5.2).
--
-- Sign convention: qty_delta is always the signed effect on AVAILABILITY.
--   received          +n   on_hand +n
--   sold              -n   on_hand -n
--   hire_out          -n   on_hand -n, on_hire +n
--   hire_return       +n   on_hand +n, on_hire -n
--   reservation_hold  -n   reserved +n   (on_hand unchanged — the gown is still on the shelf)
--   reservation_release +n reserved -n
--   adjustment/stocktake/void_reversal  either sign
-- ---------------------------------------------------------------------------
create table public.stock_movements (
  id             uuid primary key default ebc.uuid_v7(),
  store_id       uuid not null references public.stores(id) on delete restrict,
  variant_id     uuid not null references public.product_variants(id) on delete restrict,
  reason         ebc.stock_reason not null,
  qty_delta      integer not null,
  source_table   text,
  source_id      uuid,
  staff_id       uuid references public.staff(id) on delete set null,
  device_id      uuid references public.devices(id) on delete set null,
  note           text,
  occurred_at    timestamptz not null,
  recorded_at    timestamptz not null default now(),
  constraint stock_movements_nonzero_ck check (qty_delta <> 0),
  constraint stock_movements_sign_ck check (
    case reason
      when 'received'            then qty_delta > 0
      when 'sale_return'         then qty_delta > 0
      when 'hire_return'         then qty_delta > 0
      when 'cleaning_in'         then qty_delta > 0
      when 'reservation_release' then qty_delta > 0
      when 'sold'                then qty_delta < 0
      when 'hire_out'            then qty_delta < 0
      when 'write_off'           then qty_delta < 0
      when 'cleaning_out'        then qty_delta < 0
      when 'reservation_hold'    then qty_delta < 0
      else true   -- adjustment, stocktake, void_reversal may go either way
    end
  )
);
select ebc.apply_store_rls('stock_movements', p_immutable => true);
create index stock_movements_variant_idx on public.stock_movements (store_id, variant_id, occurred_at desc);
create index stock_movements_source_idx  on public.stock_movements (source_table, source_id);
create index stock_movements_sync_idx    on public.stock_movements (store_id, recorded_at);

-- ---------------------------------------------------------------------------
-- stock_levels. Derived, trigger-maintained, SELECT-only to applications.
-- The tablet projects this optimistically by replaying its own unsynced
-- movements over the last known synced level (BRIEF §5.2).
-- ---------------------------------------------------------------------------
create table public.stock_levels (
  store_id       uuid not null references public.stores(id) on delete restrict,
  variant_id     uuid not null references public.product_variants(id) on delete cascade,
  qty_on_hand    integer not null default 0,
  qty_on_hire    integer not null default 0,
  qty_reserved   integer not null default 0,
  qty_available  integer generated always as (qty_on_hand - qty_reserved) stored,
  updated_at     timestamptz not null default now(),
  primary key (store_id, variant_id)
);

-- Deliberately no INSERT/UPDATE/DELETE policy: only the SECURITY DEFINER trigger
-- below may write here. A client that tries is refused by RLS (rule 4).
alter table public.stock_levels enable row level security;
create policy stock_levels_select on public.stock_levels for select to authenticated
  using (store_id = ebc.auth_store_id());

create or replace function ebc.apply_stock_movement()
returns trigger
language plpgsql
security definer
set search_path = public, ebc
as $$
declare
  v_on_hand  integer := 0;
  v_on_hire  integer := 0;
  v_reserved integer := 0;
begin
  case new.reason
    when 'hire_out' then
      v_on_hand := new.qty_delta;
      v_on_hire := -new.qty_delta;            -- delta is negative, so on_hire rises
    when 'hire_return' then
      v_on_hand := new.qty_delta;
      v_on_hire := -new.qty_delta;            -- delta is positive, so on_hire falls
    when 'reservation_hold' then
      v_reserved := -new.qty_delta;           -- delta negative -> reserved rises
    when 'reservation_release' then
      v_reserved := -new.qty_delta;           -- delta positive -> reserved falls
    else
      v_on_hand := new.qty_delta;
  end case;

  insert into public.stock_levels as sl
    (store_id, variant_id, qty_on_hand, qty_on_hire, qty_reserved)
  values
    (new.store_id, new.variant_id, v_on_hand, v_on_hire, v_reserved)
  on conflict (store_id, variant_id) do update
    set qty_on_hand  = sl.qty_on_hand  + excluded.qty_on_hand,
        qty_on_hire  = sl.qty_on_hire  + excluded.qty_on_hire,
        qty_reserved = sl.qty_reserved + excluded.qty_reserved,
        updated_at   = now();

  return null;
end;
$$;

create trigger stock_movements_apply
  after insert on public.stock_movements
  for each row execute function ebc.apply_stock_movement();

-- Offline oversell is accepted, not prevented (BRIEF §5.2): two sales of the last
-- gown must both commit. Negative levels are therefore legal and are surfaced on
-- the Exceptions report rather than blocked by a constraint.

-- ---------------------------------------------------------------------------
-- Stocktakes. Counted vs expected, variance, approval. Approving a stocktake
-- writes 'stocktake' movements — it never edits a level directly.
-- ---------------------------------------------------------------------------
create table public.stocktakes (
  id                  uuid primary key default ebc.uuid_v7(),
  store_id            uuid not null references public.stores(id) on delete restrict,
  reference           text not null,
  status              ebc.stocktake_status not null default 'draft',
  started_by_staff_id uuid references public.staff(id) on delete set null,
  approved_by_staff_id uuid references public.staff(id) on delete set null,
  note                text,
  started_at          timestamptz not null default now(),
  approved_at         timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint stocktakes_reference_uq unique (store_id, reference)
);
select ebc.apply_store_rls('stocktakes');
create trigger stocktakes_touch before update on public.stocktakes
  for each row execute function ebc.touch_updated_at();

create table public.stocktake_lines (
  id             uuid primary key default ebc.uuid_v7(),
  store_id       uuid not null references public.stores(id) on delete restrict,
  stocktake_id   uuid not null references public.stocktakes(id) on delete cascade,
  variant_id     uuid not null references public.product_variants(id) on delete restrict,
  qty_expected   integer not null,
  qty_counted    integer,
  variance       integer generated always as (coalesce(qty_counted, 0) - qty_expected) stored,
  note           text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint stocktake_lines_uq unique (stocktake_id, variant_id)
);
select ebc.apply_store_rls('stocktake_lines');
create trigger stocktake_lines_touch before update on public.stocktake_lines
  for each row execute function ebc.touch_updated_at();
