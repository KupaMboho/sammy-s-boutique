-- ---------------------------------------------------------------------------
-- Phase 1.4 — pricing is shared across branches, and scoped by institution.
--
-- The owner's decision, and it removes the larger long-term problem. Prices
-- were per-branch, which meant every price list existed once per shop: the same
-- figures maintained twice today, five times at five branches, and drifting
-- apart the first time someone updated one and not the other. The supplier
-- sheets do not vary by branch either — they vary by *institution group*, which
-- is what actually drives the price.
--
-- So `price_lists.store_id` becomes nullable, where NULL means "every branch,
-- including ones that do not exist yet". A branch-specific list is still
-- possible by setting a store_id, and a branch list beats the shared one — the
-- admin can still change a price for one shop without a migration. It is simply
-- no longer the default, and no longer required.
--
-- `price_list_scopes` replaces the single `price_lists.institution_id` so one
-- list can serve a whole group. The old column stays for this release,
-- backfilled, and is dropped only once nothing reads it.
-- ---------------------------------------------------------------------------

alter table public.price_lists alter column store_id drop not null;

comment on column public.price_lists.store_id is
  'NULL means every branch, present and future — the normal case. A value scopes the list to one branch, which beats the shared list.';

-- price_list_items inherit their list''s reach, so their store_id becomes
-- optional for the same reason.
alter table public.price_list_items alter column store_id drop not null;

do $$
begin
  if not exists (select 1 from pg_type where typname = 'price_scope_type') then
    create type ebc.price_scope_type as enum ('global', 'institution_group', 'institution');
  end if;
end
$$;

create table public.price_list_scopes (
  id            uuid primary key default ebc.uuid_v7(),
  price_list_id uuid not null references public.price_lists(id) on delete cascade,
  scope_type    ebc.price_scope_type not null,
  -- NULL for global; a group id or an institution id otherwise. Not a foreign
  -- key because it points at one of two tables depending on scope_type; the
  -- check below keeps it honest about which.
  scope_id      uuid,
  created_at    timestamptz not null default now(),
  constraint price_list_scopes_shape check (
    (scope_type = 'global' and scope_id is null)
    or (scope_type <> 'global' and scope_id is not null)
  )
);

create unique index price_list_scopes_uq
  on public.price_list_scopes (price_list_id, scope_type, coalesce(scope_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- Backfill: an institution-scoped list keeps its meaning, everything else
-- becomes global. Nothing changes behaviour on the way through.
insert into public.price_list_scopes (price_list_id, scope_type, scope_id)
select id,
       case when institution_id is null then 'global'::ebc.price_scope_type else 'institution'::ebc.price_scope_type end,
       institution_id
from public.price_lists
on conflict do nothing;

comment on column public.price_lists.institution_id is
  'DEPRECATED — superseded by price_list_scopes, which can also target a group. Backfilled; drop once nothing reads it.';

-- ---------------------------------------------------------------------------
-- Quantity tiers. The pre-school sheet discounts from ten upwards and says the
-- rate is "determined by quantity ordered", so more tiers must be addable
-- without a migration.
-- ---------------------------------------------------------------------------
create table public.price_list_item_tiers (
  id                 uuid primary key default ebc.uuid_v7(),
  price_list_item_id uuid not null references public.price_list_items(id) on delete cascade,
  min_qty            integer not null check (min_qty >= 1),
  -- NULL keeps its meaning here as everywhere: not overridden, so the item''s
  -- price stands. 0 remains a real price of zero.
  sale_price_cents   bigint,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint price_list_item_tiers_uq unique (price_list_item_id, min_qty)
);

comment on table public.price_list_item_tiers is
  'Quantity breaks. The highest min_qty at or below the line quantity wins. A null price falls through to the item, which falls through to the variant.';

-- ---------------------------------------------------------------------------
-- RLS. A shared list is readable everywhere; writing prices stays owner/manager
-- exactly as the config tables already are.
-- ---------------------------------------------------------------------------
drop policy if exists price_lists_select on public.price_lists;
create policy price_lists_select on public.price_lists for select to authenticated
  using (store_id is null or ebc.can_access_store(store_id));

drop policy if exists price_list_items_select on public.price_list_items;
create policy price_list_items_select on public.price_list_items for select to authenticated
  using (store_id is null or ebc.can_access_store(store_id));

-- Writes: a shared row has no branch to check, so the role is the whole test.
drop policy if exists price_lists_insert on public.price_lists;
drop policy if exists price_lists_update on public.price_lists;
drop policy if exists price_lists_delete on public.price_lists;
create policy price_lists_insert on public.price_lists for insert to authenticated
  with check ((store_id is null or ebc.can_access_store(store_id)) and ebc.auth_role() in ('owner', 'manager'));
create policy price_lists_update on public.price_lists for update to authenticated
  using ((store_id is null or ebc.can_access_store(store_id)) and ebc.auth_role() in ('owner', 'manager'))
  with check ((store_id is null or ebc.can_access_store(store_id)) and ebc.auth_role() in ('owner', 'manager'));
create policy price_lists_delete on public.price_lists for delete to authenticated
  using ((store_id is null or ebc.can_access_store(store_id)) and ebc.auth_role() in ('owner', 'manager'));

drop policy if exists price_list_items_insert on public.price_list_items;
drop policy if exists price_list_items_update on public.price_list_items;
drop policy if exists price_list_items_delete on public.price_list_items;
create policy price_list_items_insert on public.price_list_items for insert to authenticated
  with check ((store_id is null or ebc.can_access_store(store_id)) and ebc.auth_role() in ('owner', 'manager'));
create policy price_list_items_update on public.price_list_items for update to authenticated
  using ((store_id is null or ebc.can_access_store(store_id)) and ebc.auth_role() in ('owner', 'manager'))
  with check ((store_id is null or ebc.can_access_store(store_id)) and ebc.auth_role() in ('owner', 'manager'));
create policy price_list_items_delete on public.price_list_items for delete to authenticated
  using ((store_id is null or ebc.can_access_store(store_id)) and ebc.auth_role() in ('owner', 'manager'));

alter table public.price_list_scopes enable row level security;
alter table public.price_list_item_tiers enable row level security;

create policy price_list_scopes_select on public.price_list_scopes for select to authenticated using (true);
create policy price_list_scopes_insert on public.price_list_scopes for insert to authenticated
  with check (ebc.auth_role() in ('owner', 'manager'));
create policy price_list_scopes_update on public.price_list_scopes for update to authenticated
  using (ebc.auth_role() in ('owner', 'manager')) with check (ebc.auth_role() in ('owner', 'manager'));
create policy price_list_scopes_delete on public.price_list_scopes for delete to authenticated
  using (ebc.auth_role() in ('owner', 'manager'));

create policy price_list_item_tiers_select on public.price_list_item_tiers for select to authenticated using (true);
create policy price_list_item_tiers_insert on public.price_list_item_tiers for insert to authenticated
  with check (ebc.auth_role() in ('owner', 'manager'));
create policy price_list_item_tiers_update on public.price_list_item_tiers for update to authenticated
  using (ebc.auth_role() in ('owner', 'manager')) with check (ebc.auth_role() in ('owner', 'manager'));
create policy price_list_item_tiers_delete on public.price_list_item_tiers for delete to authenticated
  using (ebc.auth_role() in ('owner', 'manager'));
