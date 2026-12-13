-- EBC Gowns POS — RLS coverage guard. CLAUDE.md rule 6: "There is a test that fails if
-- a table has RLS disabled — keep it passing." This is the DB-level half of that test:
-- a function the Phase 1 test suite calls, so a future migration that adds a table and
-- forgets RLS fails CI immediately rather than being caught by review.

create or replace function public.assert_all_tables_have_rls()
returns setof text
language sql
stable
as $$
  select c.relname
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind = 'r'                 -- ordinary tables only; views are exempt
    and c.relname <> 'schema_migrations'
    and not c.relrowsecurity;
$$;

comment on function public.assert_all_tables_have_rls() is
  'Returns the name of every public table with RLS disabled. Empty result = pass.
   Phase 1 test suite: select * from assert_all_tables_have_rls() should return zero rows.';

-- Sanity-check now, at migration time, rather than waiting for Phase 1's test runner.
do $$
declare
  v_offender text;
begin
  select * into v_offender from public.assert_all_tables_have_rls() limit 1;
  if v_offender is not null then
    raise exception 'RLS is not enabled on table: %. Every table must call ebc.apply_store_rls() or enable RLS directly.', v_offender;
  end if;
end;
$$;
