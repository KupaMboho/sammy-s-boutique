-- ---------------------------------------------------------------------------
-- Pooled hire deposit (ADR-011, supersedes OQ23's original per-item framing):
-- a hire agreement is charged one flat deposit regardless of item count, not
-- a deposit summed per line. Settlement needs to know how much of that flat
-- deposit is still available for a given return event, including across
-- sequential partial returns on the same agreement over time.
--
-- deposit_ledger is push-only from the client (TABLE_SYNC_SCOPE "never" —
-- packages/sync/src/types.ts) so it never syncs back down to a tablet; the
-- tablet can't derive "remaining balance" from it directly the way the admin
-- portal's deposit_balances view does. hire_agreements does sync down (it's
-- the same table hire_lines already derives its running totals against), so
-- this mirrors that exact pattern: a server-trigger-derived running total,
-- never written by a client directly, that syncs back down for the next
-- return event to read offline.
-- ---------------------------------------------------------------------------

alter table public.hire_agreements
  add column deposit_remaining_cents bigint not null default 0,
  add constraint hire_agreements_deposit_remaining_ck check (deposit_remaining_cents >= 0);

create or replace function ebc.apply_deposit_ledger_entry()
returns trigger
language plpgsql
security definer
set search_path = public, ebc
as $$
begin
  update public.hire_agreements
  set deposit_remaining_cents = deposit_remaining_cents +
    (case when new.event = 'held' then new.amount_cents else -new.amount_cents end)
  where id = new.hire_agreement_id;

  if not found then
    raise exception 'hire_agreement % not found', new.hire_agreement_id;
  end if;

  return null;
end;
$$;

create trigger deposit_ledger_apply
  after insert on public.deposit_ledger
  for each row execute function ebc.apply_deposit_ledger_entry();
