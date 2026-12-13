-- ---------------------------------------------------------------------------
-- A tablet could not see any branch but its own, so it could never send stock.
--
-- `stores_select` read `id = ebc.auth_store_id() OR ebc.auth_role() = 'owner'`.
-- A device is neither its own other branch nor an owner, so the destination
-- list on the tablet's "Stock out" screen came back empty and the screen said
-- "There is no other branch to send stock to" — which was accurate, and
-- described a policy rather than the business.
--
-- The same held for a cashier or a manager: only an owner could see that a
-- second shop existed at all. Inter-branch transfers (ADR-017) were therefore
-- unreachable from the till, which is the only place they were ever meant to
-- happen — a transfer is counted out by the people holding the gowns.
--
-- Every authenticated session here belongs to this business: a staff member or
-- a provisioned tablet. Knowing which shops exist is not a secret from them,
-- and the transfer RPC still decides what may actually be done — it refuses a
-- transfer to your own branch, and the sending branch comes from the session
-- rather than the request.
--
-- What this does NOT widen: seeing a branch tells you nothing about its stock,
-- staff, takings or customers. Every one of those is scoped by its own policy
-- on its own table, and none of them is changed here.
-- ---------------------------------------------------------------------------

drop policy if exists stores_select on public.stores;

create policy stores_select on public.stores
  for select to authenticated
  using (
    -- Your own branch, always.
    id = ebc.auth_store_id()
    -- An owner sees every branch, for group reporting (ADR-015).
    or ebc.auth_role() = 'owner'
    -- And anyone signed in can see that an *active* branch exists, which is
    -- what a transfer destination list is. A closed branch is not somewhere
    -- stock should be sent, so it stays hidden.
    or is_active
  );

comment on policy stores_select on public.stores is
  'Own branch always; every branch for an owner; and any active branch to any signed-in session, so a till can pick a transfer destination. Seeing a branch grants nothing about its stock, staff or takings.';
