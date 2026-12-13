-- ---------------------------------------------------------------------------
-- An owner can open a branch.
--
-- `stores` had SELECT and UPDATE policies and no INSERT, so there was no way to
-- add a shop from the portal — or from anywhere a client could reach. The two
-- that exist were put there by hand. That was fine while the business had two
-- and is not fine now that it is opening more.
--
-- Owner only, deliberately. A manager may edit the branch they run (the
-- existing UPDATE policy) but opening a new one is a decision about the
-- business, not about a shop floor.
--
-- No DELETE policy, equally deliberate. A branch accumulates transactions,
-- shifts and stock movements that must keep resolving to the shop that made
-- them; a closed branch is deactivated, which the UPDATE policy already allows.
-- ---------------------------------------------------------------------------

create policy stores_insert on public.stores
  for insert to authenticated
  with check (ebc.auth_role() = 'owner');

comment on policy stores_insert on public.stores is
  'Only an owner may open a branch. Closing one is a deactivation via UPDATE, never a delete — its history has to keep resolving.';
