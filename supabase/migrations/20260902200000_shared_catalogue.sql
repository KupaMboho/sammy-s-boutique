-- ---------------------------------------------------------------------------
-- The catalogue is shared across branches; stock is not.
--
-- Phase 1 made institutions and pricing shared but left categories, products
-- and product_variants scoped to one branch. The result was a second shop that
-- could not sell anything: THE GOWN FACTORY had zero categories, zero products
-- and zero variants, while every row belonged to EBC GOWNS FLORIDA.
--
-- That was an inconsistency, not a decision. The owner's instruction was that
-- both branches carry the same catalogue at the same prices, with the portal
-- able to change a price. Prices already work that way. What a shop *sells*
-- should follow the same rule as what it *charges*, or the two drift apart the
-- first time someone adds a product to one branch and not the other.
--
-- The alternative — copying the catalogue into the second branch — was
-- rejected. Two copies of the same 50 gowns means every future edit has to be
-- made twice, and the first time one is missed the branches quietly disagree
-- about what a Bachelor Gown is. One row, seen everywhere, cannot drift.
--
-- Stock stays per branch and is untouched: stock_levels is keyed
-- (store_id, variant_id), so one shared variant already holds a separate
-- quantity for each shop. Shared catalogue, separate shelves.
--
-- This also repairs inter-branch transfers (ADR-017). A transfer moves a
-- variant from one shop to another, which could not be coherent while the
-- variant itself belonged to only one of them.
-- ---------------------------------------------------------------------------

alter table public.categories       alter column store_id drop not null;
alter table public.products         alter column store_id drop not null;
alter table public.product_variants alter column store_id drop not null;

comment on column public.categories.store_id is
  'NULL means every branch, present and future — the normal case. A value scopes it to one branch.';
comment on column public.products.store_id is
  'NULL means every branch, present and future — the normal case. A value scopes it to one branch.';
comment on column public.product_variants.store_id is
  'NULL means every branch. Stock is still per branch: stock_levels is keyed (store_id, variant_id).';

-- Everything that exists today becomes shared. Both branches sell the same
-- gowns, so the rows that already describe them should be the same rows.
update public.categories       set store_id = null where store_id is not null;
update public.products         set store_id = null where store_id is not null;
update public.product_variants set store_id = null where store_id is not null;

-- ---------------------------------------------------------------------------
-- RLS: a shared row is readable everywhere; writing the catalogue stays
-- owner/manager, exactly as the other config tables do.
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['categories', 'products', 'product_variants'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete', t);

    execute format(
      'create policy %I on public.%I for select to authenticated
         using (store_id is null or ebc.can_access_store(store_id))', t || '_select', t);

    execute format(
      'create policy %I on public.%I for insert to authenticated
         with check ((store_id is null or ebc.can_access_store(store_id))
                     and ebc.auth_role() in (''owner'', ''manager''))', t || '_insert', t);

    execute format(
      'create policy %I on public.%I for update to authenticated
         using ((store_id is null or ebc.can_access_store(store_id))
                and ebc.auth_role() in (''owner'', ''manager''))
         with check ((store_id is null or ebc.can_access_store(store_id))
                     and ebc.auth_role() in (''owner'', ''manager''))', t || '_update', t);

    execute format(
      'create policy %I on public.%I for delete to authenticated
         using ((store_id is null or ebc.can_access_store(store_id))
                and ebc.auth_role() in (''owner'', ''manager''))', t || '_delete', t);
  end loop;
end
$$;

-- Nothing may be left store-scoped by accident: the whole point is that both
-- branches see one catalogue.
do $$
declare
  v_stragglers int;
begin
  select (select count(*) from public.categories where store_id is not null)
       + (select count(*) from public.products where store_id is not null)
       + (select count(*) from public.product_variants where store_id is not null)
  into v_stragglers;

  if v_stragglers > 0 then
    raise exception 'Expected every catalogue row to be shared; % are still scoped to one branch', v_stragglers;
  end if;
end
$$;
