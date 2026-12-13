-- EBC Gowns POS — hire agreements, lines, returns, and the append-only deposit ledger.
--
-- Deposits are a liability, not revenue (BRIEF §6, CLAUDE.md domain notes). §6's starting
-- schema put a `total_deposit_held` column on hire_agreements — that is a mutable balance
-- with the same conflict hazard as a stock quantity. Instead: deposit_ledger is an
-- append-only event stream (held/refunded/forfeited/applied_to_fee) and "deposits
-- currently held" is a SUM, exactly like stock_levels is a SUM of movements.

create table public.hire_agreements (
  id                 uuid primary key default ebc.uuid_v7(),
  store_id           uuid not null references public.stores(id) on delete restrict,
  transaction_id     uuid not null references public.transactions(id) on delete restrict,
  customer_id        uuid not null references public.customers(id) on delete restrict,
  hire_policy_id     uuid not null references public.hire_policies(id) on delete restrict,
  hire_start         date not null,
  due_date           date not null,
  ceremony_date      date,
  institution_id     uuid references public.institutions(id) on delete set null,
  status             ebc.hire_status not null default 'active',
  closed_at          timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint hire_agreements_due_ck check (due_date >= hire_start)
);
select ebc.apply_store_rls('hire_agreements');
create trigger hire_agreements_touch before update on public.hire_agreements
  for each row execute function ebc.touch_updated_at();
create index hire_agreements_customer_idx on public.hire_agreements (store_id, customer_id);
create index hire_agreements_status_idx   on public.hire_agreements (store_id, status) where status <> 'returned';
create index hire_agreements_due_idx      on public.hire_agreements (store_id, due_date) where status in ('active', 'partially_returned', 'overdue');

-- status is the one genuinely mutable field on this table (active -> overdue ->
-- partially_returned -> returned/written_off is a state machine, not a financial
-- fact); it is maintained by application code / a scheduled job, not by the client
-- writing money fields, which stay on hire_lines and deposit_ledger instead.

create table public.hire_lines (
  id                uuid primary key default ebc.uuid_v7(),
  store_id          uuid not null references public.stores(id) on delete restrict,
  hire_agreement_id uuid not null references public.hire_agreements(id) on delete restrict,
  transaction_line_id uuid references public.transaction_lines(id) on delete set null,
  variant_id        uuid not null references public.product_variants(id) on delete restrict,
  qty_out           integer not null,
  qty_returned      integer not null default 0,
  qty_lost          integer not null default 0,
  qty_damaged       integer not null default 0,
  deposit_cents_per_unit bigint not null,
  due_date          date not null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint hire_lines_qty_out_ck  check (qty_out > 0),
  constraint hire_lines_qty_sum_ck  check (qty_returned + qty_lost + qty_damaged <= qty_out),
  constraint hire_lines_deposit_ck  check (deposit_cents_per_unit >= 0)
);
select ebc.apply_store_rls('hire_lines');
create trigger hire_lines_touch before update on public.hire_lines
  for each row execute function ebc.touch_updated_at();
create index hire_lines_agreement_idx on public.hire_lines (hire_agreement_id);

-- Every settlement of returned/lost/damaged quantity is a compensating event on
-- top of the line, never an edit to qty_out itself — that field is fixed at issue.

-- ---------------------------------------------------------------------------
-- hire_returns / hire_return_line_events. Partial returns are normal (cap back,
-- gown not yet) — one return event can cover several agreement lines, and each
-- line's outcome (condition, fee) is its own row.
-- ---------------------------------------------------------------------------
create table public.hire_returns (
  id                  uuid primary key default ebc.uuid_v7(),
  store_id            uuid not null references public.stores(id) on delete restrict,
  hire_agreement_id   uuid not null references public.hire_agreements(id) on delete restrict,
  transaction_id      uuid references public.transactions(id) on delete restrict,
  staff_id            uuid not null references public.staff(id) on delete restrict,
  note                text,
  occurred_at         timestamptz not null,
  recorded_at         timestamptz not null default now()
);
select ebc.apply_store_rls('hire_returns', p_immutable => true);
create index hire_returns_agreement_idx on public.hire_returns (hire_agreement_id, occurred_at);

create table public.hire_return_line_events (
  id                    uuid primary key default ebc.uuid_v7(),
  store_id              uuid not null references public.stores(id) on delete restrict,
  hire_return_id        uuid not null references public.hire_returns(id) on delete restrict,
  hire_line_id          uuid not null references public.hire_lines(id) on delete restrict,
  qty                   integer not null,
  condition             ebc.item_condition not null,
  days_late             integer not null default 0,
  late_fee_cents        bigint  not null default 0,
  damage_fee_tier_id    uuid references public.damage_fee_tiers(id) on delete set null,
  damage_fee_cents      bigint  not null default 0,
  note                  text,
  recorded_at           timestamptz not null default now(),
  constraint hrle_qty_ck       check (qty > 0),
  constraint hrle_late_ck      check (days_late >= 0),
  constraint hrle_late_fee_ck  check (late_fee_cents >= 0),
  constraint hrle_damage_ck    check (damage_fee_cents >= 0),
  constraint hrle_damage_tier_ck check (
    (condition = 'ok' and damage_fee_tier_id is null)
    or (condition <> 'ok')
  )
);
select ebc.apply_store_rls('hire_return_line_events', p_immutable => true);
create index hrle_return_idx on public.hire_return_line_events (hire_return_id);
create index hrle_line_idx   on public.hire_return_line_events (hire_line_id);

-- A hire_lines row is a live running total (qty_returned/lost/damaged); that
-- total is maintained here from the append-only event stream, so the client
-- never writes it directly — the same "derive, don't mutate" shape as stock.
create or replace function ebc.apply_hire_return_line_event()
returns trigger
language plpgsql
security definer
set search_path = public, ebc
as $$
begin
  update public.hire_lines
  set qty_returned = qty_returned + (case when new.condition = 'ok'      then new.qty else 0 end),
      qty_damaged  = qty_damaged  + (case when new.condition = 'damaged' then new.qty else 0 end),
      qty_lost     = qty_lost     + (case when new.condition = 'lost'    then new.qty else 0 end)
  where id = new.hire_line_id;

  if not found then
    raise exception 'hire_line % not found', new.hire_line_id;
  end if;

  return null;
end;
$$;

create trigger hire_return_line_events_apply
  after insert on public.hire_return_line_events
  for each row execute function ebc.apply_hire_return_line_event();

-- Guards qty_out at the DB level even though the client also checks it, per
-- BRIEF §5.3 ("never trust a client-computed total") extended to quantities.
create or replace function ebc.guard_hire_line_overreturn()
returns trigger
language plpgsql
as $$
begin
  if new.qty_returned + new.qty_lost + new.qty_damaged > new.qty_out then
    raise exception 'hire_line % over-returned: % + % + % > %',
      new.id, new.qty_returned, new.qty_lost, new.qty_damaged, new.qty_out
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger hire_lines_overreturn_guard
  before update on public.hire_lines
  for each row execute function ebc.guard_hire_line_overreturn();

-- ---------------------------------------------------------------------------
-- deposit_ledger. Append-only. "Deposits held / refunded / forfeited" are three
-- distinct reportable figures (BRIEF §6); only the forfeited portion is income.
-- ---------------------------------------------------------------------------
create table public.deposit_ledger (
  id                  uuid primary key default ebc.uuid_v7(),
  store_id            uuid not null references public.stores(id) on delete restrict,
  hire_agreement_id   uuid not null references public.hire_agreements(id) on delete restrict,
  hire_line_id        uuid references public.hire_lines(id) on delete restrict,
  event               ebc.deposit_event not null,
  amount_cents        bigint not null,
  transaction_id      uuid references public.transactions(id) on delete restrict,
  hire_return_id      uuid references public.hire_returns(id) on delete restrict,
  staff_id            uuid references public.staff(id) on delete set null,
  approved_by_staff_id uuid references public.staff(id) on delete set null,
  note                text,
  occurred_at         timestamptz not null,
  recorded_at         timestamptz not null default now(),
  constraint deposit_ledger_amount_ck check (amount_cents > 0)
);
select ebc.apply_store_rls('deposit_ledger', p_immutable => true);
create index deposit_ledger_agreement_idx on public.deposit_ledger (hire_agreement_id, occurred_at);

-- "Deposits currently held" per agreement = held - refunded - forfeited - applied_to_fee.
create view public.deposit_balances
with (security_invoker = true)
as
select
  store_id,
  hire_agreement_id,
  sum(case when event = 'held'            then amount_cents else 0 end) as held_cents,
  sum(case when event = 'refunded'        then amount_cents else 0 end) as refunded_cents,
  sum(case when event = 'forfeited'       then amount_cents else 0 end) as forfeited_cents,
  sum(case when event = 'applied_to_fee'  then amount_cents else 0 end) as applied_to_fee_cents,
  sum(case when event = 'held' then amount_cents else -amount_cents end) as balance_cents
from public.deposit_ledger
group by store_id, hire_agreement_id;
