-- Sammy's Boutique: baseline schema (Phase 5, ADR-017).
--
-- Mirrors the device schema (apps/mobile/lib/db/schema.ts, v1–v3) table for table and
-- column for column, plus two server-only columns on every table:
--   owner_id          the signed-in user; the RLS key
--   server_updated_at the server's change stamp; the pull cursor (never the device clock)
--
-- Like the device: no foreign keys. Rows arrive in any order from two devices, and a
-- payment must never be refused because its sale lands a second later (ADR-017).
-- Check constraints match the device's, so anything the device accepted, the server accepts.
--
-- Conflict rules (docs/PLAN.md §4) are enforced here, in triggers, not in the app:
--   insert-only ledgers   updates refused
--   reference rows        last write wins on updated_at
--   sales / purchases     status only moves forward
--
-- Append-only: change the schema with a new migration file, never by editing this one.

create schema if not exists private;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.settings (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  device_id text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  business_name text not null,
  tagline text not null,
  receipt_footer text,
  phone text,
  default_zar_per_usd_e4 integer not null check (default_zar_per_usd_e4 > 0),
  low_stock_default integer not null default 3
);

create table public.fx_rates (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  device_id text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  effective_date date not null,
  zar_per_usd_e4 integer not null check (zar_per_usd_e4 > 0),
  note text
);

create table public.categories (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  device_id text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  key text not null,
  name text not null,
  sort_order integer not null default 0
);

create table public.products (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  device_id text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  category_id uuid,
  name text not null,
  brand_code text,
  variant text,
  sell_price_usd_cents bigint check (sell_price_usd_cents >= 0),
  list_cost_zar_cents bigint check (list_cost_zar_cents >= 0),
  avg_cost_usd_cents bigint, -- each device's cache; never read from here (ADR-011)
  pack_size integer not null default 1 check (pack_size > 0),
  reorder_level integer,
  photo_path text,
  barcode text,
  is_active boolean not null default true,
  needs_review boolean not null default false,
  review_note text
);

create table public.price_rules (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  device_id text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  product_id uuid not null,
  buy_qty integer not null check (buy_qty >= 2),
  bundle_price_usd_cents bigint not null check (bundle_price_usd_cents >= 0),
  is_active boolean not null default true
);

create table public.suppliers (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  device_id text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  name text not null,
  country text,
  currency text not null default 'ZAR',
  contact_name text,
  phone text,
  notes text
);

create table public.customers (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  device_id text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  name text not null,
  phone text,
  business_name text,
  notes text
);

create table public.purchases (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  device_id text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  supplier_id uuid,
  purchased_on date not null,
  currency text not null default 'ZAR' check (currency in ('ZAR', 'USD')),
  zar_per_usd_e4 integer not null check (zar_per_usd_e4 > 0),
  goods_total_zar_cents bigint not null,
  extra_costs_zar_cents bigint not null default 0,
  status text not null default 'received' check (status in ('draft', 'received', 'voided')),
  void_reason text,
  note text
);

create table public.purchase_lines (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  device_id text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  purchase_id uuid not null,
  product_id uuid not null,
  packs integer not null default 0,
  pack_size integer not null,
  loose_units integer not null default 0,
  units integer not null check (units > 0),
  unit_cost_zar_cents bigint not null,
  allocated_extra_zar_cents bigint not null default 0,
  landed_unit_cost_usd_cents bigint not null
);

create table public.sales (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  device_id text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  -- Not unique here: a reinstalled device that sells before signing in can repeat a
  -- number, and refusing that sale would lose it from the backup (ADR-017).
  receipt_no text not null,
  sold_at timestamptz not null,
  customer_id uuid,
  location_note text,
  kind text not null default 'sale' check (kind in ('sale', 'layby', 'credit')),
  status text not null check (
    status in ('completed', 'open', 'voided', 'refunded', 'partially_refunded', 'cancelled')
  ),
  subtotal_cents bigint not null,
  line_discount_cents bigint not null default 0,
  cart_discount_cents bigint not null default 0,
  total_cents bigint not null,
  due_date date,
  void_reason text,
  closed_at timestamptz
);

create table public.sale_lines (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  device_id text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  sale_id uuid not null,
  product_id uuid not null,
  product_name text not null,
  qty integer not null check (qty > 0),
  unit_price_usd_cents bigint not null,
  unit_cost_usd_cents bigint not null,
  price_rule_id uuid,
  multibuy_discount_cents bigint not null default 0,
  line_discount_cents bigint not null default 0,
  line_total_cents bigint not null,
  cost_source text not null default 'average'
    check (cost_source in ('average', 'list_estimate', 'unknown'))
);

create table public.payments (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  device_id text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  sale_id uuid not null,
  paid_at timestamptz not null,
  method text not null check (method in ('cash', 'ecocash', 'card', 'bank_transfer', 'other')),
  amount_cents bigint not null,
  tendered_cents bigint,
  change_cents bigint,
  reference text,
  kind text not null default 'payment' check (kind in ('payment', 'deposit', 'refund'))
);

create table public.refunds (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  device_id text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  sale_id uuid not null,
  refunded_at timestamptz not null,
  reason text not null,
  amount_cents bigint not null,
  restock boolean not null default true
);

create table public.refund_lines (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  device_id text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  refund_id uuid not null,
  sale_line_id uuid not null,
  qty integer not null check (qty > 0),
  amount_cents bigint not null
);

create table public.stock_movements (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  device_id text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  product_id uuid not null,
  occurred_at timestamptz not null,
  qty integer not null check (qty <> 0),
  type text not null check (type in ('opening', 'purchase', 'sale', 'refund', 'void',
    'adjust_count', 'damaged', 'expired', 'personal_use',
    'layby_reserve', 'layby_release', 'purchase_void')),
  unit_cost_usd_cents bigint,
  ref_table text,
  ref_id text,
  reason text
);

create table public.expenses (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  device_id text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  spent_on date not null,
  category text not null check (
    category in ('transport', 'data_airtime', 'packaging', 'stock_transport', 'other')
  ),
  amount_usd_cents bigint not null check (amount_usd_cents >= 0),
  method text,
  note text
);

create table public.cash_ups (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  device_id text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  business_date date not null,
  expected_cash_cents bigint not null,
  counted_cash_cents bigint not null,
  variance_cents bigint not null,
  note text
);

create index idx_sales_owner_receipt on public.sales (owner_id, receipt_no);
create index idx_sales_sold_at on public.sales (sold_at);
create index idx_sale_lines_sale on public.sale_lines (sale_id);
create index idx_payments_sale on public.payments (sale_id);
create index idx_stock_movements_product on public.stock_movements (product_id, occurred_at);

-- ---------------------------------------------------------------------------
-- Conflict rules (PLAN.md §4)
-- ---------------------------------------------------------------------------

-- Every write gets a fresh server stamp. clock_timestamp(), not now(): rows written in
-- one request get distinct stamps, so the pull cursor is strictly ordered.
create function private.sync_stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.server_updated_at := clock_timestamp();
  return new;
end;
$$;

-- Ledgers are append-only (rule 7): a correction is a new row, never an edit.
create function private.sync_insert_only() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception '% rows are never changed once written', tg_table_name
    using errcode = '42501';
end;
$$;

-- Reference rows: the newest edit (device updated_at) wins. A stale edit is ignored,
-- but the row is re-stamped so the device that sent it pulls back the winner.
create function private.sync_last_write_wins() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.updated_at < old.updated_at then
    old.server_updated_at := clock_timestamp();
    return old;
  end if;
  new.id := old.id;
  new.owner_id := old.owner_id;
  new.server_updated_at := clock_timestamp();
  return new;
end;
$$;

create function private.status_rank(tbl text, status text) returns integer
language sql immutable set search_path = '' as $$
  select case
    when tbl = 'purchases' then
      case status when 'draft' then 0 when 'received' then 1 when 'voided' then 2 end
    else
      case status
        when 'open' then 0
        when 'completed' then 1
        when 'partially_refunded' then 2
        when 'refunded' then 3
        when 'voided' then 3
        when 'cancelled' then 3
      end
  end;
$$;

-- Sales and purchases: status only moves forward (open → completed → refunded, or
-- → voided / cancelled), so a device that was offline cannot undo a void. At the
-- same step, the newer edit wins.
create function private.sync_forward_status() returns trigger
language plpgsql set search_path = '' as $$
declare
  old_rank integer := private.status_rank(tg_table_name, old.status);
  new_rank integer := private.status_rank(tg_table_name, new.status);
begin
  if new_rank < old_rank or (new_rank = old_rank and new.updated_at < old.updated_at) then
    old.server_updated_at := clock_timestamp();
    return old;
  end if;
  new.id := old.id;
  new.owner_id := old.owner_id;
  new.server_updated_at := clock_timestamp();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Security and plumbing, the same for every table
-- ---------------------------------------------------------------------------

-- The one list of synced tables. A test (packages/sync/src/serverSchema.test.ts)
-- checks it against the device's table list and the create table statements above.
create function private.sync_tables() returns text[]
language sql immutable set search_path = '' as $$
  select array[
    'settings', 'fx_rates', 'categories', 'products', 'price_rules', 'suppliers',
    'customers', 'purchases', 'purchase_lines', 'sales', 'sale_lines', 'payments',
    'refunds', 'refund_lines', 'stock_movements', 'expenses', 'cash_ups'
  ]::text[];
$$;

do $$
declare
  tbl text;
  insert_only text[] := array[
    'fx_rates', 'purchase_lines', 'sale_lines', 'payments', 'refunds', 'refund_lines',
    'stock_movements'
  ];
  forward_status text[] := array['sales', 'purchases'];
  update_fn text;
begin
  foreach tbl in array private.sync_tables() loop
    -- Row-level security: each signed-in user sees and writes only their own rows.
    execute format('alter table public.%I enable row level security', tbl);
    execute format(
      'create policy %I on public.%I for all to authenticated
         using (owner_id = (select auth.uid()))
         with check (owner_id = (select auth.uid()))',
      tbl || '_owner', tbl);

    -- No delete for anyone through the API: soft delete only (rule 7).
    execute format('revoke all on public.%I from anon, authenticated', tbl);
    execute format('grant select, insert, update on public.%I to authenticated', tbl);

    -- The pull cursor.
    execute format(
      'create index %I on public.%I (owner_id, server_updated_at, id)',
      'idx_' || tbl || '_sync', tbl);

    execute format(
      'create trigger sync_stamp before insert on public.%I
         for each row execute function private.sync_stamp()', tbl);

    update_fn := case
      when tbl = any (insert_only) then 'private.sync_insert_only'
      when tbl = any (forward_status) then 'private.sync_forward_status'
      else 'private.sync_last_write_wins'
    end;
    execute format(
      'create trigger sync_rule before update on public.%I
         for each row execute function %s()', tbl, update_fn);
  end loop;
end;
$$;

grant usage on schema private to authenticated;
grant execute on function private.sync_tables() to authenticated;
grant execute on function private.status_rank(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- The three calls the app makes (packages/sync/src/supabase.ts)
-- ---------------------------------------------------------------------------

-- Applies the device's queued changes in order. Each change succeeds or fails on its
-- own; the answer lists them by mutation id. Runs as the caller, so RLS applies.
create function public.sync_push(mutations jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  m jsonb;
  tbl text;
  payload jsonb;
  cols text;
  sets text;
  touched integer;
  results jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;

  for m in select value from jsonb_array_elements(mutations) loop
    begin
      tbl := m ->> 'table';
      payload := m -> 'payload';
      if not (tbl = any (private.sync_tables())) then
        raise exception 'Unknown table %', tbl using errcode = '22023';
      end if;
      if jsonb_typeof(payload) <> 'object' or payload ->> 'id' is null then
        raise exception 'Change has no row id' using errcode = '22023';
      end if;

      if m ->> 'op' = 'insert' then
        select string_agg(format('%I', k), ', ') into cols
        from jsonb_object_keys(payload) as k
        where k not in ('owner_id', 'server_updated_at');
        -- Already there (a retry after a lost answer, or the other device's copy of
        -- a seeded row): nothing to do.
        execute format(
          'insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1)
           on conflict (id) do nothing',
          tbl, cols, cols, tbl)
          using payload;
      elsif m ->> 'op' = 'update' then
        select string_agg(format('%I = r.%I', k, k), ', ') into sets
        from jsonb_object_keys(payload) as k
        where k not in ('id', 'owner_id', 'server_updated_at');
        if sets is null then
          raise exception 'Change has nothing to update' using errcode = '22023';
        end if;
        execute format(
          'update public.%I t set %s from jsonb_populate_record(null::public.%I, $1) r
           where t.id = r.id',
          tbl, sets, tbl)
          using payload;
        get diagnostics touched = row_count;
        if touched = 0 then
          raise exception 'This row is not on the server yet' using errcode = 'P0002';
        end if;
      else
        raise exception 'Unknown change type %', m ->> 'op' using errcode = '22023';
      end if;

      results := results || jsonb_build_object('id', m ->> 'id', 'ok', true);
    exception when others then
      results := results || jsonb_build_object('id', m ->> 'id', 'ok', false, 'error', sqlerrm);
    end;
  end loop;

  return results;
end;
$$;

-- Rows after the cursor, oldest stamp first. Rows stamped in the last 15 seconds wait
-- for the next pull: a request can take up to the 8-second statement timeout to
-- commit, and a row stamped before an earlier-committed one must not be skipped.
create function public.sync_pull(
  tbl text,
  after_ts timestamptz,
  after_id uuid,
  max_rows integer
) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  result jsonb;
begin
  if not (tbl = any (private.sync_tables())) then
    raise exception 'Unknown table %', tbl using errcode = '22023';
  end if;
  execute format(
    'select coalesce(jsonb_agg(to_jsonb(t) order by t.server_updated_at, t.id), ''[]''::jsonb)
     from (
       select * from public.%I
       where (server_updated_at, id) > ($1, $2)
         and server_updated_at < now() - interval ''15 seconds''
       order by server_updated_at, id
       limit $3
     ) t',
    tbl)
    into result
    using coalesce(after_ts, '-infinity'::timestamptz),
          coalesce(after_id, '00000000-0000-0000-0000-000000000000'::uuid),
          least(greatest(coalesce(max_rows, 500), 1), 1000);
  return result;
end;
$$;

-- Which tables have anything after the device's cursors: one cheap call per quiet sync.
create function public.sync_changed_tables(watermarks jsonb) returns text[]
language plpgsql stable security invoker set search_path = '' as $$
declare
  tbl text;
  w jsonb;
  found_any boolean;
  changed text[] := '{}';
begin
  for tbl in select jsonb_object_keys(watermarks) loop
    if not (tbl = any (private.sync_tables())) then
      continue;
    end if;
    w := watermarks -> tbl;
    execute format(
      'select exists (
         select 1 from public.%I
         where (server_updated_at, id) > ($1, $2)
           and server_updated_at < now() - interval ''15 seconds''
       )',
      tbl)
      into found_any
      using coalesce((w ->> 'ts')::timestamptz, '-infinity'::timestamptz),
            coalesce((w ->> 'id')::uuid, '00000000-0000-0000-0000-000000000000'::uuid);
    if found_any then
      changed := changed || tbl;
    end if;
  end loop;
  return changed;
end;
$$;

revoke all on function public.sync_push(jsonb) from public, anon;
revoke all on function public.sync_pull(text, timestamptz, uuid, integer) from public, anon;
revoke all on function public.sync_changed_tables(jsonb) from public, anon;
grant execute on function public.sync_push(jsonb) to authenticated;
grant execute on function public.sync_pull(text, timestamptz, uuid, integer) to authenticated;
grant execute on function public.sync_changed_tables(jsonb) to authenticated;
