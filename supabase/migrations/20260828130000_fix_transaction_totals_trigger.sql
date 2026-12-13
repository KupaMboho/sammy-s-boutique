-- ---------------------------------------------------------------------------
-- Fix ebc.validate_transaction_totals(): it's a shared deferred constraint
-- trigger on three tables (transactions, transaction_lines, payments), fired
-- once at commit regardless of which one's insert triggered it. The original
-- `coalesce(new.transaction_id, new.id)` assumed every one of those three row
-- types has a `transaction_id` field — but `transactions` itself only has
-- `id`. Referencing a field that genuinely doesn't exist on that row type
-- isn't a null-coalescing case, it's a hard PL/pgSQL error ("record "new" has
-- no field "transaction_id""), thrown on every single transactions insert —
-- this has silently broken every sale/hire sync since the original migration
-- (20260826120400_sales.sql), never noticed until the first real end-to-end
-- checkout was actually pushed. Branch on TG_TABLE_NAME instead of guessing.
-- ---------------------------------------------------------------------------

create or replace function ebc.validate_transaction_totals()
returns trigger
language plpgsql
as $$
declare
  v_txn_id     uuid := case when TG_TABLE_NAME = 'transactions' then new.id else new.transaction_id end;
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
