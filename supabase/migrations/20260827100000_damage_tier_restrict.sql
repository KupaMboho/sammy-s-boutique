-- EBC Gowns POS — make hire_return_line_events.damage_fee_tier_id consistent
-- with the rest of this schema's stance on immutable financial history.
--
-- hire_return_line_events is append-only (p_immutable => true) — the fee
-- amount on a historical return event never changes. But the FK to the tier
-- that was applied was ON DELETE SET NULL, the only reference into that
-- immutable history that wasn't RESTRICT. Deleting a damage_fee_tier that had
-- actually been used on a real return would silently blank out which tier
-- applied on that record — a smaller version of the same problem fixed for
-- products.category_id in 20260827090100. RESTRICT makes a used tier fall
-- back to deactivate (via the admin app's deleteOrDeactivate helper) instead
-- of quietly erasing which policy was in effect for that return.

alter table public.hire_return_line_events
  drop constraint hire_return_line_events_damage_fee_tier_id_fkey,
  add constraint hire_return_line_events_damage_fee_tier_id_fkey
    foreign key (damage_fee_tier_id) references public.damage_fee_tiers(id) on delete restrict;
