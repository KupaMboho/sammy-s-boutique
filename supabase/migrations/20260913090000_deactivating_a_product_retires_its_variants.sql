-- ---------------------------------------------------------------------------
-- A variant cannot outlive its product.
--
-- Deleting a product in the portal falls back to deactivating it when
-- something already references it (deleteOrDeactivate — the database decides
-- what is safe to remove). That set products.is_active = false and left every
-- child variant is_active = true.
--
-- Nothing downstream noticed, because every list filters on the variant's own
-- flag and none joined back to the product. So a "deleted" product's sizes kept
-- appearing in Stock, in the receive picker, in transfers, in price lists and
-- in the valuation report. Reported from the counter: 8 deactivated products
-- were still contributing 15 live-looking variants to a 113-row stock list, and
-- receiving stock meant reading past them every time.
--
-- Fixed here rather than in the nine queries that each forgot the join. A
-- filter has to be remembered by every future query; an invariant held by the
-- database is true for the portal, the till, a CSV import and anything written
-- next. `product_variants.is_active` becomes reliable on its own, which is what
-- all that code already assumed.
-- ---------------------------------------------------------------------------

create or replace function ebc.retire_variants_with_product()
returns trigger
language plpgsql
as $$
begin
  if old.is_active and not new.is_active then
    update public.product_variants
    set is_active = false, updated_at = now()
    where product_id = new.id and is_active;
  end if;
  return new;
end;
$$;

comment on function ebc.retire_variants_with_product() is
  'Deactivating a product deactivates its variants. Reactivation is deliberately '
  'not mirrored: bringing a product back must not silently resurrect a size that '
  'was retired on its own, so the portal reactivates variants explicitly.';

drop trigger if exists products_retire_variants on public.products;
create trigger products_retire_variants
  after update of is_active on public.products
  for each row execute function ebc.retire_variants_with_product();

-- Backfill the ones already stranded.
update public.product_variants v
set is_active = false, updated_at = now()
from public.products p
where p.id = v.product_id and v.is_active and not p.is_active;

do $$
declare v_left int;
begin
  select count(*) into v_left
  from public.product_variants v join public.products p on p.id = v.product_id
  where v.is_active and not p.is_active;
  if v_left > 0 then
    raise exception 'Backfill missed % variant(s) under a deactivated product', v_left;
  end if;
end
$$;
