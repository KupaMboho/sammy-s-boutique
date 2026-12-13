-- ---------------------------------------------------------------------------
-- ADR-011 (this session): a hire's deposit is one flat amount per agreement,
-- no longer itemized as a `transaction_lines` row of line_type = 'deposit'.
-- ebc.validate_transaction_totals() still summed transaction_lines for
-- line_type = 'deposit' and cross-checked that sum against
-- transactions.deposit_total_cents — a sum that is now always zero, since no
-- such lines are ever written anymore. Every hire checkout with a non-zero
-- deposit has been failing this check since ADR-011 shipped (confirmed by
-- testing a realistic transaction+line+payment insert, then cleaning it up).
--
-- deposit_total_cents is no longer itemized, so it's no longer cross-checked
-- against transaction_lines at all — it's taken as given (the client can only
-- ever set it via applyFlatHireDeposit, packages/core, which is the actual
-- source of truth now) and used directly in the total-balance formula in
-- place of the old summed-from-lines v_dep.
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
    coalesce(sum(tax_cents)              filter (where line_type <> 'deposit'), 0)
  into v_sub, v_disc, v_tax
  from public.transaction_lines
  where transaction_id = v_txn_id;

  if (t.subtotal_cents, t.discount_cents, t.tax_cents) is distinct from (v_sub, v_disc, v_tax) then
    raise exception
      'Transaction % totals do not match its lines (client sent %/%/%, lines give %/%/%)',
      v_txn_id, t.subtotal_cents, t.discount_cents, t.tax_cents,
      v_sub, v_disc, v_tax
      using errcode = 'check_violation';
  end if;

  if t.total_cents <> (v_sub - v_disc + v_tax + t.deposit_total_cents) then
    raise exception 'Transaction % total % does not equal % - % + % + %',
      v_txn_id, t.total_cents, v_sub, v_disc, v_tax, t.deposit_total_cents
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
