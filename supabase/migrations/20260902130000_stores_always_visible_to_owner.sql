-- ---------------------------------------------------------------------------
-- The branch list itself must not be filtered by the branch selection.
--
-- 20260902120000 gave an owner an active branch via the x-active-store header,
-- and `stores` is scoped like every other table — so selecting a branch also
-- narrowed the list of branches to that one, and the switcher lost every option
-- but the one already chosen. A one-way door: pick Branch B and there is no
-- route back to Branch A short of clearing site data.
--
-- `stores` therefore keeps ADR-015's rule without the header narrowing: an
-- owner always sees every branch, everyone else sees only their own. This is a
-- read of names and addresses, not of trading data — the operational tables
-- stay filtered, which is the whole point of the selection.
-- ---------------------------------------------------------------------------

drop policy if exists stores_select on public.stores;

create policy stores_select on public.stores for select to authenticated
  using (id = ebc.auth_store_id() or ebc.auth_role() = 'owner');
