-- ---------------------------------------------------------------------------
-- Shared-catalogue reads require an actual staff role.
--
-- Every branch-scoped table is guarded by ebc.can_access_store(store_id). The
-- shared tables — one catalogue, one price list, one list of institutions
-- across all four branches — carry store_id is null, and were written as
-- "store_id is null or can_access_store(store_id)". That first clause is true
-- for *any* authenticated JWT, including one carrying no app_metadata at all.
--
-- Such a JWT is obtainable: the project's auth server has signup enabled and
-- the anon key is public by design (it ships inside the APK and the admin
-- bundle). So anyone could register an account and read the full catalogue,
-- the price lists, the institution client list and the branch list. Writes
-- were always refused — this is a disclosure hole, not a tampering one — but
-- pricing and the customer list are exactly what a competitor would want.
--
-- ebc.auth_role() already returns 'none' for such a token, so the fix is to
-- say out loud what these policies always meant: staff of this business, not
-- merely someone holding a session.
--
-- This is defence in depth and is not a substitute for closing public signup
-- on the auth server (see docs/OPEN_QUESTIONS.md OQ35) — it is the half that
-- lives in the database, where it cannot be undone by a dashboard toggle.
-- ---------------------------------------------------------------------------

create or replace function ebc.is_staff()
returns boolean
language sql
stable
as $$
  select ebc.auth_role() in ('owner', 'manager', 'cashier', 'device');
$$;

comment on function ebc.is_staff() is
  'True when the caller''s JWT carries one of this system''s four roles. A '
  'self-registered account has no app_metadata.role and is therefore not staff.';

-- Shared tables keyed by a nullable store_id: null means "every branch".
do $$
declare t text;
begin
  foreach t in array array[
    'categories', 'products', 'product_variants',
    'price_lists', 'price_list_items', 'institutions'
  ] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format($f$
      create policy %I on public.%I for select to authenticated
      using (ebc.is_staff() and (store_id is null or ebc.can_access_store(store_id)))
    $f$, t || '_select', t);
  end loop;
end
$$;

-- Shared tables with no store_id of their own, previously `using (true)`.
do $$
declare t text;
begin
  foreach t in array array[
    'institution_price_groups', 'price_list_scopes', 'price_list_item_tiers'
  ] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format($f$
      create policy %I on public.%I for select to authenticated
      using (ebc.is_staff())
    $f$, t || '_select', t);
  end loop;
end
$$;

-- Reached through their institution, so they inherit its scope; the added
-- clause is the same staff check, applied before the join runs.
drop policy if exists faculties_select on public.faculties;
create policy faculties_select on public.faculties for select to authenticated
using (
  ebc.is_staff()
  and exists (
    select 1 from public.institutions i
    where i.id = faculties.institution_id
      and (i.store_id is null or ebc.can_access_store(i.store_id))
  )
);

drop policy if exists institution_regalia_specs_select on public.institution_regalia_specs;
create policy institution_regalia_specs_select on public.institution_regalia_specs for select to authenticated
using (
  ebc.is_staff()
  and exists (
    select 1 from public.institutions i
    where i.id = institution_regalia_specs.institution_id
      and (i.store_id is null or ebc.can_access_store(i.store_id))
  )
);

-- stores: the `or is_active` clause exists so a till can name the branch it is
-- transferring stock to (a2bba01). It was written as "any active branch" and
-- read by anyone at all; it means "any active branch, to staff".
drop policy if exists stores_select on public.stores;
create policy stores_select on public.stores for select to authenticated
using (
  ebc.is_staff()
  and (id = ebc.auth_store_id() or ebc.auth_role() = 'owner' or is_active)
);

-- A role-less session must now see nothing. Fails the migration if it does.
do $$
declare
  v_claims text := current_setting('request.jwt.claims', true);
  v_role   text := current_setting('role', true);
  t text; n int; v_leaks text := '';
begin
  perform set_config('request.jwt.claims', json_build_object(
    'sub', gen_random_uuid()::text, 'role', 'authenticated',
    'app_metadata', json_build_object())::text, true);
  perform set_config('role', 'authenticated', true);

  foreach t in array array[
    'stores','categories','products','product_variants','price_lists','price_list_items',
    'institutions','institution_price_groups','price_list_scopes','price_list_item_tiers',
    'faculties','institution_regalia_specs'
  ] loop
    execute format('select count(*) from public.%I', t) into n;
    if n > 0 then v_leaks := v_leaks || t || ' (' || n || ' rows) '; end if;
  end loop;

  perform set_config('role', coalesce(v_role, 'postgres'), true);
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);

  if v_leaks <> '' then
    raise exception 'A role-less account can still read: %', v_leaks;
  end if;
end
$$;
