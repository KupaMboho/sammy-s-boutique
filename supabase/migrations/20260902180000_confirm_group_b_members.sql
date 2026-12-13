-- ---------------------------------------------------------------------------
-- OQ30 answered: the supplier sheet's "KZN / UV / NMV" are UKZN, UNIVEN and NMU.
--
-- Phase 1 seeded these three ungrouped, each carrying a note saying the
-- membership was unconfirmed, because reading a three-letter abbreviation as an
-- institution is a guess and "NMV" matches no institution exactly. The owner
-- confirmed all three on 2026-09-02, so they join price group B and the notes
-- come off.
--
-- The other 13 ungrouped institutions stay ungrouped. There is still no
-- evidence they share a price with anything, and inventing a membership would
-- apply a negotiated rate to a university that never negotiated it.
-- ---------------------------------------------------------------------------

update public.institutions
set price_group_id = (select id from public.institution_price_groups where code = 'GROUP_B'),
    notes = null,
    updated_at = now()
where short_name in ('UKZN', 'UNIVEN', 'NMU');

do $$
declare
  v_missing text;
begin
  select string_agg(short_name, ', ')
  into v_missing
  from public.institutions
  where short_name in ('UKZN', 'UNIVEN', 'NMU')
    and price_group_id is distinct from (select id from public.institution_price_groups where code = 'GROUP_B');

  if v_missing is not null then
    raise exception 'Expected UKZN, UNIVEN and NMU in GROUP_B; these are not: %', v_missing;
  end if;
end
$$;
