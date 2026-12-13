-- ---------------------------------------------------------------------------
-- price_list_scopes could never reach a tablet.
--
-- The sync engine pulls each table ordered by a cursor column, defaulting to
-- `updated_at`. This table was created with only `created_at`, and was not
-- listed among the client's cursor overrides — so the pull asked for a column
-- that does not exist and failed every cycle.
--
-- Each table's pull is separately trapped, so nothing crashed. The scopes
-- simply never arrived, and without them every price list on the tablet falls
-- back to the deprecated `price_lists.institution_id` — which is NULL on all
-- three live lists, because they are scoped by group now. Every list would have
-- read as "applies to everyone", so a UJ graduate would have been charged the
-- walk-in price instead of the Group A rate: R280 hoods sold at whatever the
-- variant says, with nothing on screen to suggest anything was wrong.
--
-- Adding the column fixes the cursor. The trigger keeps it honest, and matters
-- for a second reason: the pull carries no tombstones, so a scope that is
-- deleted and re-inserted server-side leaves the old row on every tablet
-- forever, and a list would then match on both its old and its new group. With
-- a stable row that is updated in place, the change propagates instead of
-- accumulating — see the matching admin change.
-- ---------------------------------------------------------------------------

alter table public.price_list_scopes
  add column if not exists updated_at timestamptz not null default now();

drop trigger if exists price_list_scopes_touch on public.price_list_scopes;
create trigger price_list_scopes_touch
  before update on public.price_list_scopes
  for each row
  execute function ebc.touch_updated_at();

comment on column public.price_list_scopes.updated_at is
  'Sync cursor. The tablet pulls this table ordered by updated_at; without it the pull asks for a missing column and the table never syncs.';
