-- ---------------------------------------------------------------------------
-- A variant that is not stock tracked must not move stock.
--
-- `is_made_to_order` and `is_stock_tracked` were added in Phase 1 as columns
-- nothing enforced. The POS now skips the movement for them, but a rule that
-- lives only in the tablet is a rule that holds until someone imports a CSV,
-- runs a script, or ships a build that forgets it — and this one fails quietly:
-- levels are derived from the ledger, so a "sold" movement against a bin that
-- never existed drives it steadily negative with nothing to correct except
-- another adjustment.
--
-- Sale-shaped movements are blocked outright. Adjustments and stocktakes are
-- allowed through: if a variant was tracked yesterday and is not today, someone
-- still has to be able to zero the stock it left behind.
-- ---------------------------------------------------------------------------

create or replace function ebc.forbid_movement_on_untracked_variant()
returns trigger
language plpgsql
security definer
set search_path = public, ebc, pg_catalog
as $$
declare
  v_tracked boolean;
  v_mto     boolean;
begin
  select is_stock_tracked, is_made_to_order
  into v_tracked, v_mto
  from public.product_variants
  where id = new.variant_id;

  if v_tracked is null then
    return new;  -- unknown variant is the FK's problem, not this trigger's
  end if;

  if (v_tracked = false or v_mto = true)
     and new.reason in ('sold', 'sale_return', 'hire_out', 'hire_return',
                        'reservation_hold', 'reservation_release',
                        'transfer_out', 'transfer_in') then
    raise exception
      'Variant % is made to order or not stock tracked, so it cannot record a % movement. Correct the variant in the catalogue, or use an adjustment.',
      new.variant_id, new.reason
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

drop trigger if exists forbid_movement_on_untracked_variant on public.stock_movements;
create trigger forbid_movement_on_untracked_variant
  before insert on public.stock_movements
  for each row
  execute function ebc.forbid_movement_on_untracked_variant();

comment on function ebc.forbid_movement_on_untracked_variant() is
  'Blocks sale/hire/reservation/transfer movements for made-to-order or untracked variants. Adjustments and stocktakes stay allowed so an existing balance can still be cleared.';
