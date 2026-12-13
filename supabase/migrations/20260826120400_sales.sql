-- EBC Gowns POS — shifts, cash management, transactions, lines, payments.
--
-- CLAUDE.md rule 5: financial records are immutable. Transactions carry no mutable
-- status column — a void is a compensating transaction that references the original,
-- and voided-ness is derived (see the transaction_state view at the foot of this file).

-- ---------------------------------------------------------------------------
-- shifts. Blind cash count at close: the cashier counts first, and only then is
-- the expected figure revealed (BRIEF §7.1). closing_* stay null until close.
-- ---------------------------------------------------------------------------
create table public.shifts (
  id                     uuid primary key default ebc.uuid_v7(),
  store_id               uuid not null references public.stores(id) on delete restrict,
  device_id              uuid not null references public.devices(id) on delete restrict,
  opened_by_staff_id     uuid not null references public.staff(id) on delete restrict,
  closed_by_staff_id     uuid references public.staff(id) on delete restrict,
  approved_by_staff_id   uuid references public.staff(id) on delete restrict,
  status                 ebc.shift_status not null default 'open',
  opening_float_cents    bigint not null,
  counted_cash_cents     bigint,
  expected_cash_cents    bigint,
  variance_cents         bigint generated always as
                           (coalesce(counted_cash_cents, 0) - coalesce(expected_cash_cents, 0)) stored,
  note                   text,
  opened_at              timestamptz not null,
  closed_at              timestamptz,
  recorded_at            timestamptz not null default now(),
  constraint shifts_float_ck   check (opening_float_cents >= 0),
  constraint shifts_counted_ck check (counted_cash_cents is null or counted_cash_cents >= 0),
  constraint shifts_closed_ck  check (
    status = 'open'
    or (closed_at is not null and closed_by_staff_id is not null and counted_cash_cents is not null)
  )
);
select ebc.apply_store_rls('shifts');

-- One open shift per device at a time.
create unique index shifts_one_open_idx on public.shifts (device_id) where status = 'open';
create index shifts_store_idx on public.shifts (store_id, opened_at desc);

-- A closed shift is a financial record: it never reopens and its counts never change.
create or replace function ebc.guard_shift_close()
returns trigger
language plpgsql
as $$
begin
  if old.status = 'closed' then
    raise exception 'Shift % is closed and cannot be modified. Correct it with a cash movement.',
      old.id using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;

create trigger shifts_guard before update on public.shifts
  for each row execute function ebc.guard_shift_close();

-- ---------------------------------------------------------------------------
-- cash_movements. Mid-shift pickups and payouts. Append-only.
-- ---------------------------------------------------------------------------
create table public.cash_movements (
  id           uuid primary key default ebc.uuid_v7(),
  store_id     uuid not null references public.stores(id) on delete restrict,
  shift_id     uuid not null references public.shifts(id) on delete restrict,
  kind         ebc.cash_movement_kind not null,
  amount_cents bigint not null,
  reason       text not null,
  staff_id     uuid references public.staff(id) on delete set null,
  approved_by_staff_id uuid references public.staff(id) on delete set null,
  occurred_at  timestamptz not null,
  recorded_at  timestamptz not null default now(),
  constraint cash_movements_amount_ck check (amount_cents > 0),
  constraint cash_movements_reason_ck check (length(btrim(reason)) > 0)
);
select ebc.apply_store_rls('cash_movements', p_immutable => true);
create index cash_movements_shift_idx on public.cash_movements (shift_id, occurred_at);

-- No-sale (drawer open) events are logged to audit_log, not here — no money moves.

-- ---------------------------------------------------------------------------
-- parked_sales. Park/resume is a UI convenience, not a financial event, so it is
-- deliberately kept out of `transactions` — that table stays strictly immutable.
-- ---------------------------------------------------------------------------
create table public.parked_sales (
  id          uuid primary key default ebc.uuid_v7(),
  store_id    uuid not null references public.stores(id) on delete restrict,
  device_id   uuid not null references public.devices(id) on delete restrict,
  staff_id    uuid references public.staff(id) on delete set null,
  label       text,
  cart        jsonb not null,
  parked_at   timestamptz not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
select ebc.apply_store_rls('parked_sales');
create trigger parked_sales_touch before update on public.parked_sales
  for each row execute function ebc.touch_updated_at();

-- ---------------------------------------------------------------------------
-- transactions. Append-only.
--
-- device_reference is printed immediately and is generatable offline
-- (EBC-{DEVICE_CODE}-{YYMMDD}-{seq}). server_invoice_no is the authoritative
-- sequential number assigned on sync (BRIEF §5.2).
--
-- deposit_total_cents is tracked separately from subtotal because deposits are a
-- liability, not revenue — the single most load-bearing decision in this schema.
-- ---------------------------------------------------------------------------
create sequence if not exists public.invoice_no_seq as bigint start 1;

create table public.transactions (
  id                     uuid primary key default ebc.uuid_v7(),
  store_id               uuid not null references public.stores(id) on delete restrict,
  device_id              uuid not null references public.devices(id) on delete restrict,
  shift_id               uuid references public.shifts(id) on delete restrict,
  staff_id               uuid not null references public.staff(id) on delete restrict,
  customer_id            uuid references public.customers(id) on delete set null,
  type                   ebc.txn_type not null,
  device_reference       text not null,
  server_invoice_no      bigint,
  reverses_transaction_id uuid references public.transactions(id) on delete restrict,
  subtotal_cents         bigint not null default 0,
  discount_cents         bigint not null default 0,
  tax_cents              bigint not null default 0,
  deposit_total_cents    bigint not null default 0,
  total_cents            bigint not null default 0,
  approved_by_staff_id   uuid references public.staff(id) on delete set null,
  void_reason            text,
  occurred_at            timestamptz not null,
  recorded_at            timestamptz not null default now(),
  constraint transactions_device_ref_uq unique (store_id, device_reference),
  constraint transactions_invoice_no_uq unique (store_id, server_invoice_no),
  constraint transactions_discount_ck   check (discount_cents >= 0),
  constraint transactions_deposit_ck    check (deposit_total_cents >= 0),
  constraint transactions_reversal_ck   check (
    (type in ('void', 'refund', 'return') and reverses_transaction_id is not null)
    or (type not in ('void', 'refund') )
  ),
  constraint transactions_void_reason_ck check (type <> 'void' or void_reason is not null)
);
select ebc.apply_store_rls('transactions', p_immutable => true);

-- A transaction can be voided at most once.
create unique index transactions_one_void_idx
  on public.transactions (reverses_transaction_id)
  where type = 'void';

create index transactions_shift_idx    on public.transactions (shift_id, occurred_at);
create index transactions_customer_idx on public.transactions (store_id, customer_id);
create index transactions_sync_idx     on public.transactions (store_id, recorded_at);
create index transactions_date_idx     on public.transactions (store_id, occurred_at desc);

-- ---------------------------------------------------------------------------
-- transaction_lines. line_type separates sale/hire revenue from deposit liability.
-- ---------------------------------------------------------------------------
create table public.transaction_lines (
  id                uuid primary key default ebc.uuid_v7(),
  store_id          uuid not null references public.stores(id) on delete restrict,
  transaction_id    uuid not null references public.transactions(id) on delete restrict,
  variant_id        uuid references public.product_variants(id) on delete restrict,
  line_type         ebc.line_type not null,
  fee_kind          ebc.fee_kind,
  description       text,
  qty               integer not null,
  unit_price_cents  bigint  not null,
  discount_cents    bigint  not null default 0,
  tax_cents         bigint  not null default 0,
  tax_class         ebc.tax_class not null default 'standard',
  line_total_cents  bigint generated always as
                      (qty * unit_price_cents - discount_cents + tax_cents) stored,
  sort_order        integer not null default 0,
  recorded_at       timestamptz not null default now(),
  constraint txn_lines_qty_ck      check (qty > 0),
  constraint txn_lines_price_ck    check (unit_price_cents >= 0),
  constraint txn_lines_discount_ck check (discount_cents >= 0 and discount_cents <= qty * unit_price_cents),
  constraint txn_lines_tax_ck      check (tax_cents >= 0),
  constraint txn_lines_variant_ck  check (line_type in ('fee', 'delivery') or variant_id is not null),
  constraint txn_lines_fee_ck      check ((line_type = 'fee') = (fee_kind is not null))
);
select ebc.apply_store_rls('transaction_lines', p_immutable => true);
create index txn_lines_txn_idx     on public.transaction_lines (transaction_id);
create index txn_lines_variant_idx on public.transaction_lines (store_id, variant_id);

-- ---------------------------------------------------------------------------
-- payments. Multiple rows = split payment. Append-only.
-- ---------------------------------------------------------------------------
create table public.payments (
  id                 uuid primary key default ebc.uuid_v7(),
  store_id           uuid not null references public.stores(id) on delete restrict,
  transaction_id     uuid not null references public.transactions(id) on delete restrict,
  method             ebc.payment_method not null,
  direction          ebc.payment_direction not null default 'in',
  amount_cents       bigint not null,
  tendered_cents     bigint,
  change_cents       bigint,
  external_reference text,
  occurred_at        timestamptz not null,
  recorded_at        timestamptz not null default now(),
  constraint payments_amount_ck check (amount_cents > 0),
  constraint payments_cash_ck check (
    method <> 'cash' or tendered_cents is null or tendered_cents >= amount_cents
  )
);
select ebc.apply_store_rls('payments', p_immutable => true);
create index payments_txn_idx on public.payments (transaction_id);

-- ---------------------------------------------------------------------------
-- Server-side total validation (BRIEF §5.3 — never trust a client-computed total).
--
-- DEFERRABLE INITIALLY DEFERRED so the whole cart commits as one unit: the header,
-- its lines and its payments arrive together and are checked once at COMMIT.
-- ---------------------------------------------------------------------------
create or replace function ebc.validate_transaction_totals()
returns trigger
language plpgsql
as $$
declare
  v_txn_id     uuid := coalesce(new.transaction_id, new.id);
  t            record;
  v_sub        bigint;
  v_disc       bigint;
  v_tax        bigint;
  v_dep        bigint;
  v_paid       bigint;
begin
  select * into t from public.transactions where id = v_txn_id;
  if not found then
    return null;   -- header rolled back; nothing to validate
  end if;

  select
    coalesce(sum(qty * unit_price_cents) filter (where line_type <> 'deposit'), 0),
    coalesce(sum(discount_cents)         filter (where line_type <> 'deposit'), 0),
    coalesce(sum(tax_cents)              filter (where line_type <> 'deposit'), 0),
    coalesce(sum(line_total_cents)       filter (where line_type =  'deposit'), 0)
  into v_sub, v_disc, v_tax, v_dep
  from public.transaction_lines
  where transaction_id = v_txn_id;

  if (t.subtotal_cents, t.discount_cents, t.tax_cents, t.deposit_total_cents)
     is distinct from (v_sub, v_disc, v_tax, v_dep) then
    raise exception
      'Transaction % totals do not match its lines (client sent %/%/%/%, lines give %/%/%/%)',
      v_txn_id, t.subtotal_cents, t.discount_cents, t.tax_cents, t.deposit_total_cents,
      v_sub, v_disc, v_tax, v_dep
      using errcode = 'check_violation';
  end if;

  if t.total_cents <> (v_sub - v_disc + v_tax + v_dep) then
    raise exception 'Transaction % total % does not equal % - % + % + %',
      v_txn_id, t.total_cents, v_sub, v_disc, v_tax, v_dep
      using errcode = 'check_violation';
  end if;

  -- A parked or zero-value transaction takes no payment; anything else must balance.
  select coalesce(sum(case when direction = 'in' then amount_cents else -amount_cents end), 0)
  into v_paid
  from public.payments where transaction_id = v_txn_id;

  if t.total_cents <> 0 and v_paid <> t.total_cents then
    raise exception 'Transaction % is settled by % but totals %',
      v_txn_id, v_paid, t.total_cents
      using errcode = 'check_violation';
  end if;

  return null;
end;
$$;

create constraint trigger transactions_totals_ck
  after insert on public.transactions
  deferrable initially deferred
  for each row execute function ebc.validate_transaction_totals();

create constraint trigger transaction_lines_totals_ck
  after insert on public.transaction_lines
  deferrable initially deferred
  for each row execute function ebc.validate_transaction_totals();

create constraint trigger payments_totals_ck
  after insert on public.payments
  deferrable initially deferred
  for each row execute function ebc.validate_transaction_totals();

-- ---------------------------------------------------------------------------
-- Derived voided-ness, so the counter doesn't pay for the append-only model with
-- an N+1 lookup.
-- ---------------------------------------------------------------------------
create view public.transaction_state
with (security_invoker = true)
as
select
  t.*,
  case
    when v.id is not null then 'voided'::ebc.txn_status
    else 'completed'::ebc.txn_status
  end                as state,
  v.id               as voided_by_transaction_id,
  v.occurred_at      as voided_at
from public.transactions t
left join public.transactions v
  on v.reverses_transaction_id = t.id and v.type = 'void';
