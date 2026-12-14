-- Staff and roles (Phase 5b, ADR-018).
--
-- One business, several people. The business is identified by its owner's user id,
-- which every row already carries as owner_id. A person who signs in is either:
--   - the owner: no staff row points at their login; they act on their own business;
--   - a member: an active staff row links their login (user_id) to the business,
--     with a role (owner, manager, supervisor).
-- Anyone whose login was ever linked to a staff row but is no longer active gets no
-- business at all: removing someone takes their access away on their next request.
--
-- Every table's security rules now ask two questions: is this row in my business,
-- and does my role allow this? The role matrix is packages/core/src/permissions.ts.
-- Append-only: change with a new migration, never by editing this one.

-- ---------------------------------------------------------------------------
-- The staff table (synced like every other table; device schema v5)
-- ---------------------------------------------------------------------------

create table public.staff (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  device_id text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  staff_id uuid,
  name text not null,
  role text not null check (role in ('owner', 'manager', 'supervisor')),
  email text,
  user_id uuid references auth.users (id) on delete set null,
  is_active boolean not null default true
);

-- A login belongs to at most one active staff row.
create unique index idx_staff_one_active_login on public.staff (user_id)
  where user_id is not null and is_active and deleted_at is null;
create index idx_staff_login on public.staff (user_id);

-- Who wrote each row (device and website alike).
alter table public.settings add column staff_id uuid;
alter table public.fx_rates add column staff_id uuid;
alter table public.categories add column staff_id uuid;
alter table public.products add column staff_id uuid;
alter table public.price_rules add column staff_id uuid;
alter table public.suppliers add column staff_id uuid;
alter table public.customers add column staff_id uuid;
alter table public.purchases add column staff_id uuid;
alter table public.purchase_lines add column staff_id uuid;
alter table public.sales add column staff_id uuid;
alter table public.sale_lines add column staff_id uuid;
alter table public.payments add column staff_id uuid;
alter table public.refunds add column staff_id uuid;
alter table public.refund_lines add column staff_id uuid;
alter table public.stock_movements add column staff_id uuid;
alter table public.expenses add column staff_id uuid;
alter table public.cash_ups add column staff_id uuid;

-- ---------------------------------------------------------------------------
-- Who am I? (private schema: not reachable through the API)
-- ---------------------------------------------------------------------------

-- security definer so they can read staff rows before any policy lets them; they
-- only ever look at the caller's own login (auth.uid()) and return one value.
create function private.my_business() returns uuid
language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null then null
    when exists (select 1 from public.staff s where s.user_id = auth.uid()) then (
      select s.owner_id from public.staff s
      where s.user_id = auth.uid() and s.is_active and s.deleted_at is null
      limit 1
    )
    else auth.uid()
  end;
$$;

create function private.my_role() returns text
language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null then null
    when exists (select 1 from public.staff s where s.user_id = auth.uid()) then (
      select s.role from public.staff s
      where s.user_id = auth.uid() and s.is_active and s.deleted_at is null
      limit 1
    )
    else 'owner'
  end;
$$;

revoke all on function private.my_business() from public, anon;
revoke all on function private.my_role() from public, anon;
grant execute on function private.my_business() to authenticated;
grant execute on function private.my_role() to authenticated;

-- What the app and website show: the signed-in person's business, role and staff row.
create function public.my_membership() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'business_id', private.my_business(),
    'role', private.my_role(),
    'staff_id', (
      select s.id from public.staff s
      where s.user_id = auth.uid() and s.is_active and s.deleted_at is null
      limit 1
    )
  );
$$;
revoke all on function public.my_membership() from public, anon;
grant execute on function public.my_membership() to authenticated;

-- ---------------------------------------------------------------------------
-- The synced table list now includes staff
-- ---------------------------------------------------------------------------

create or replace function private.sync_tables() returns text[]
language sql immutable set search_path = '' as $$
  select array[
    'settings', 'staff', 'fx_rates', 'categories', 'products', 'price_rules', 'suppliers',
    'customers', 'purchases', 'purchase_lines', 'sales', 'sale_lines', 'payments',
    'refunds', 'refund_lines', 'stock_movements', 'expenses', 'cash_ups'
  ]::text[];
$$;

-- staff gets the plumbing every baseline table got.
alter table public.staff enable row level security;
revoke all on public.staff from anon, authenticated;
grant select, insert, update on public.staff to authenticated;
create index idx_staff_sync on public.staff (owner_id, server_updated_at, id);
create trigger sync_stamp before insert on public.staff
  for each row execute function private.sync_stamp();
create trigger sync_rule before update on public.staff
  for each row execute function private.sync_last_write_wins();

-- ---------------------------------------------------------------------------
-- Security rules by role (replaces the baseline's single owner policy)
-- ---------------------------------------------------------------------------

do $$
declare
  tbl text;
  readers text[];
  writers text[];
  everyone constant text[] := array['owner', 'manager', 'supervisor'];
  owner_manager constant text[] := array['owner', 'manager'];
  owner_only constant text[] := array['owner'];
  extra text;
begin
  foreach tbl in array private.sync_tables() loop
    -- New rows land in the signed-in person's business, whoever they are.
    execute format(
      'alter table public.%I alter column owner_id set default private.my_business()', tbl);

    execute format('drop policy if exists %I on public.%I', tbl || '_owner', tbl);

    -- Read: costs live in purchases; supervisors do not see them (approved matrix).
    readers := case
      when tbl in ('purchases', 'purchase_lines', 'expenses') then owner_manager
      else everyone
    end;

    -- Write, by the approved matrix.
    writers := case
      when tbl in ('settings', 'fx_rates', 'staff') then owner_only
      when tbl in ('categories', 'products', 'price_rules', 'suppliers', 'purchases',
                   'purchase_lines', 'expenses') then owner_manager
      else everyone
    end;

    -- Stock arriving with a cost (opening counts, deliveries) is owner/manager work;
    -- anyone may sell, recount or write off.
    extra := case
      when tbl = 'stock_movements' then
        ' and (private.my_role() = any (array[''owner'', ''manager'']) or type not in (''opening'', ''purchase'', ''purchase_void''))'
      else ''
    end;

    execute format(
      'create policy %I on public.%I for select to authenticated
         using (owner_id = (select private.my_business()) and (select private.my_role()) = any (%L::text[]))',
      tbl || '_read', tbl, readers);
    execute format(
      'create policy %I on public.%I for insert to authenticated
         with check (owner_id = (select private.my_business()) and (select private.my_role()) = any (%L::text[])%s)',
      tbl || '_insert', tbl, writers, extra);
    execute format(
      'create policy %I on public.%I for update to authenticated
         using (owner_id = (select private.my_business()) and (select private.my_role()) = any (%L::text[]))
         with check (owner_id = (select private.my_business()) and (select private.my_role()) = any (%L::text[])%s)',
      tbl || '_update', tbl, writers, writers, extra);
  end loop;
end;
$$;
