-- ---------------------------------------------------------------------------
-- 20260828130000's fix was itself wrong in a subtler way: a SQL CASE
-- expression requires every branch to be type-checked against NEW's actual
-- row type as part of building one execution plan for the whole expression —
-- it does NOT short-circuit the unreached branch the way procedural control
-- flow does. So `case when TG_TABLE_NAME = 'transactions' then new.id else
-- new.transaction_id end` still failed with the exact same "record "new" has
-- no field "transaction_id"" error on a transactions-table invocation, even
-- though that branch is never actually selected — confirmed by testing
-- directly against a real (committed, then cleaned up) insert.
--
-- A genuine PL/pgSQL IF/ELSE block doesn't have this problem: each branch is
-- a separate statement, only evaluated (and thus only field-checked) when
-- actually reached at runtime.
-- ---------------------------------------------------------------------------

create or replace function ebc.validate_transaction_totals()
returns trigger
language plpgsql
as $$
declare
  v_txn_id     uuid;
  t            record;
  v_sub        bigint;
  v_disc       bigint;
  v_tax        bigint;
  v_dep        bigint;
  v_paid       bigint;
begin
  if TG_TABLE_NAME = 'transactions' then
    v_txn_id := new.id;
  else
    v_txn_id := new.transaction_id;
  end if;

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
