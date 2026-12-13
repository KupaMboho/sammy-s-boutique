-- ---------------------------------------------------------------------------
-- Security hardening: configuration and identity tables become admin-write.
--
-- ADR-010 states the device account is "intentionally the lowest privilege in
-- the system" and that a lost or stolen tablet "cannot rewrite store settings,
-- tax config, or hire policy even with valid credentials." That was only ever
-- true of `stores`. Every other policy checks `store_id = auth_store_id()` and
-- nothing else — 1 of 113 policies checked a role — so any store-scoped
-- session, very much including the tablet's, could rewrite prices, edit the
-- catalogue, alter devices, and update `staff`.
--
-- The last of those is the sharp one: `staff` carries `role` and `pin_hash`, so
-- a stolen tablet's session could set its own PIN, promote a cashier to owner,
-- or lock the owner out. The tablet's session lives in AsyncStorage
-- unencrypted and auto-refreshes indefinitely, so "stolen tablet" means
-- "durable API credentials", not merely "someone holding a device".
--
-- Split by what the POS actually pushes (packages/sync's SyncTable): it never
-- writes any table below, so restricting these costs the counter nothing.
-- Operational tables (transactions, payments, customers, hires, orders,
-- reservations, shifts...) deliberately stay store-scoped — the tablet must
-- write those to work offline, and they are already append-only where it
-- matters.
-- ---------------------------------------------------------------------------

create or replace function ebc.apply_admin_write_rls(p_table text)
returns void
language plpgsql
as $$
begin
  -- Reads stay store-scoped: the tablet must still see the catalogue, prices
  -- and policy to sell offline. Only writes narrow.
  execute format('drop policy if exists %I on public.%I', p_table || '_insert', p_table);
  execute format('drop policy if exists %I on public.%I', p_table || '_update', p_table);
  execute format('drop policy if exists %I on public.%I', p_table || '_delete', p_table);

  execute format($f$
    create policy %I on public.%I for insert to authenticated
    with check (store_id = ebc.auth_store_id() and ebc.auth_role() in ('owner', 'manager'))
  $f$, p_table || '_insert', p_table);

  execute format($f$
    create policy %I on public.%I for update to authenticated
    using (store_id = ebc.auth_store_id() and ebc.auth_role() in ('owner', 'manager'))
    with check (store_id = ebc.auth_store_id() and ebc.auth_role() in ('owner', 'manager'))
  $f$, p_table || '_update', p_table);

  execute format($f$
    create policy %I on public.%I for delete to authenticated
    using (store_id = ebc.auth_store_id() and ebc.auth_role() in ('owner', 'manager'))
  $f$, p_table || '_delete', p_table);
end;
$$;

-- Catalogue and pricing: rewriting these is the most direct route from a
-- stolen tablet to stolen money (sell a R2000 gown for R1).
select ebc.apply_admin_write_rls('products');
select ebc.apply_admin_write_rls('product_variants');
select ebc.apply_admin_write_rls('categories');
select ebc.apply_admin_write_rls('price_lists');
select ebc.apply_admin_write_rls('price_list_items');

-- Policy and configuration.
select ebc.apply_admin_write_rls('damage_fee_tiers');
select ebc.apply_admin_write_rls('settings');
select ebc.apply_admin_write_rls('institutions');

-- Identity: which tablets exist, and who may open them.
select ebc.apply_admin_write_rls('devices');

-- Stock counts are an admin exercise; the tablet posts stock_movements, never
-- a stocktake.
select ebc.apply_admin_write_rls('stocktakes');
select ebc.apply_admin_write_rls('stocktake_lines');

-- hire_policies is insert-only (ADR-007), so it has no update/delete policy to
-- replace — only the insert narrows.
drop policy if exists hire_policies_insert on public.hire_policies;
create policy hire_policies_insert on public.hire_policies for insert to authenticated
  with check (store_id = ebc.auth_store_id() and ebc.auth_role() in ('owner', 'manager'));

-- ---------------------------------------------------------------------------
-- staff is a special case, and the most important one.
--
-- The tablet has exactly one legitimate reason to write it: re-saving its own
-- `pin_hash` at the current bcrypt cost after a successful unlock (ADR-013).
-- It has no business setting `role`, `full_name`, `is_active` or
-- `auth_user_id`. RLS cannot express "only this column", but column-level
-- privileges can — so `authenticated` keeps UPDATE on `pin_hash` alone.
--
-- Creating, renaming, promoting and deactivating staff all run through the
-- provision-account edge function under the service role, which checks the
-- caller is an owner. That path is unaffected: service_role bypasses both RLS
-- and column grants.
-- ---------------------------------------------------------------------------
drop policy if exists staff_insert on public.staff;
drop policy if exists staff_update on public.staff;
drop policy if exists staff_delete on public.staff;

create policy staff_insert on public.staff for insert to authenticated
  with check (store_id = ebc.auth_store_id() and ebc.auth_role() in ('owner', 'manager'));

create policy staff_update on public.staff for update to authenticated
  using (store_id = ebc.auth_store_id())
  with check (store_id = ebc.auth_store_id());

create policy staff_delete on public.staff for delete to authenticated
  using (store_id = ebc.auth_store_id() and ebc.auth_role() in ('owner', 'manager'));

revoke update on public.staff from authenticated;
grant update (pin_hash) on public.staff to authenticated;
