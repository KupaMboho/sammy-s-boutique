-- ---------------------------------------------------------------------------
-- Lay-buy: the shop holds the gown, the customer pays it off, then collects.
--
-- Most of this already existed. An order carries instalments (account_payments),
-- a balance that maintains itself, quotations and invoices, and a status flow
-- ending in `collected`. Lay-buy is an order with two differences:
--
--   It holds stock. Orders deliberately do not — OQ16 and ADR-003 recorded the
--   owner's answer that bulk orders accept oversell rather than reserve. A
--   lay-buy is the opposite case: the customer has paid toward one specific
--   gown and it must not be sold to somebody else. The hold goes through
--   stock_movements like every other stock change (Hard Rule 4), using the
--   reservation_hold/reservation_release reasons that already exist.
--
--   The money is held, not earned. Instalments are a liability until the goods
--   leave the shop, the same treatment CLAUDE.md already requires of deposits.
--
-- The policy is per branch and insert-only, exactly like hire_policies
-- (ADR-007): changing a term must not rewrite what an existing lay-buy agreed
-- to. The till refuses to start one at a branch with no policy rather than
-- inventing a term — Hard Rule 2.
--
-- Confirmed by the owner on 2026-09-19:
--   - three months to pay
--   - no minimum deposit "yet", so the column is nullable and NULL means none;
--     a zero would read as a decision nobody made
--   - money is kept until the customer claims it — nothing is forfeited, and
--     no clock writes anything off. That is why there is no forfeiture column.
--   - the customer may change their mind about the item
-- ---------------------------------------------------------------------------

alter type ebc.order_type add value if not exists 'lay_buy';

create table if not exists public.lay_buy_policies (
  id                   uuid primary key default ebc.uuid_v7(),
  store_id             uuid not null references public.stores(id) on delete restrict,
  effective_from       timestamptz not null default now(),
  -- Three months, confirmed. Stored rather than hardcoded so a branch can
  -- differ and so a change does not need a new build.
  term_days            integer not null,
  -- NULL means no minimum has been set. Deliberately not 0: "any amount is
  -- fine" and "somebody decided the minimum is nothing" are different facts,
  -- and only one of them was told to us.
  minimum_deposit_cents bigint,
  created_by_staff_id  uuid references public.staff(id) on delete set null,
  note                 text,
  created_at           timestamptz not null default now(),
  constraint lay_buy_term_ck check (term_days > 0),
  constraint lay_buy_min_deposit_ck check (minimum_deposit_cents is null or minimum_deposit_cents >= 0)
);

select ebc.apply_store_rls('lay_buy_policies', p_immutable => true);
create index if not exists lay_buy_policies_store_idx
  on public.lay_buy_policies (store_id, effective_from desc);

comment on table public.lay_buy_policies is
  'Lay-buy terms in force at a branch. Insert-only (ADR-007): a change is a new '
  'row, so a lay-buy already running keeps the terms it was agreed under.';
