-- ---------------------------------------------------------------------------
-- The owner's active branch (ADR-015 follow-up).
--
-- ADR-015 let an owner reach every branch. That is correct for permission and
-- wrong for presentation: with two branches, every list in the portal would
-- return both merged, with nothing on a row saying which shop it belongs to. A
-- stock list showing 40 gowns across two shops as one number is not a smaller
-- problem than not seeing them at all.
--
-- So the owner also gets an *active branch*, sent as the `x-active-store`
-- request header. When set, they see that branch; when absent, they still see
-- everything, which keeps group-level reporting possible.
--
-- The header is a FILTER, never a PERMISSION. It can only ever narrow what an
-- owner already reaches, and it is ignored entirely for every other role — a
-- manager or a device sending it gains nothing, because their branch is fixed
-- by the JWT. Anyone can forge a header; nobody can forge their way into
-- another branch with one.
-- ---------------------------------------------------------------------------

create or replace function ebc.active_store_id()
returns uuid
language sql
stable
as $$
  select nullif(
    coalesce(current_setting('request.headers', true)::json ->> 'x-active-store', ''),
    ''
  )::uuid;
$$;

comment on function ebc.active_store_id() is
  'Optional branch filter from the x-active-store request header. Narrows an owner''s view; never widens anyone''s.';

create or replace function ebc.can_access_store(p_store_id uuid)
returns boolean
language sql
stable
as $$
  select case
    when ebc.auth_role() = 'owner' then
      -- No header: every branch, so group reporting still works. With one:
      -- just that branch. coalesce handles the null-comparison when unset.
      coalesce(ebc.active_store_id() = p_store_id, true)
    else
      -- Unchanged, and deliberately not consulting the header at all.
      p_store_id = ebc.auth_store_id()
  end;
$$;

comment on function ebc.can_access_store(uuid) is
  'True when the caller may act in the given store: their own branch, or — for an owner — any branch, optionally narrowed to the one named by x-active-store.';
