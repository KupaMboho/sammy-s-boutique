-- ---------------------------------------------------------------------------
-- Atomic multi-row push (ADR-012).
--
-- validate_transaction_totals() is a DEFERRABLE INITIALLY DEFERRED constraint
-- trigger, written on the assumption stated in its own comment: "the header,
-- its lines and its payments arrive together and are checked once at COMMIT."
-- The outbox sync engine (ADR-001) pushes one row per HTTP request, so each
-- row is its own database transaction and the deferral never spans the cart.
-- The header therefore commits alone and is checked against zero lines:
--   "Transaction ... totals do not match its lines (client sent 80000/0/0,
--    lines give 0/0/0)"
-- and every dependent row then fails its foreign key because the header was
-- rolled back. Split payments were unreachable for the same reason. No sale
-- has ever synced.
--
-- This restores the assumption instead of weakening the check: one RPC call is
-- one transaction, so a whole cart (header + lines + payments + hire rows)
-- lands atomically and the deferred triggers fire exactly once, at the end,
-- with the complete picture — which is what BRIEF §5.3's "never trust a
-- client-computed total" needs in order to mean anything.
--
-- Deliberately generic rather than one RPC per flow: the outbox already stores
-- {table, op, payload} rows, so this takes an ordered array of exactly that
-- shape and replays it. Sales, hires, returns, refunds, voids, reservations
-- and orders all reuse it with no per-flow server code.
--
-- SECURITY INVOKER (the default — deliberately *not* security definer): the
-- batch must run as the calling device and stay subject to the same RLS
-- policies as a direct insert, so this is a transaction-boundary fix and not
-- a privilege escalation. Table names are checked against a fixed allowlist
-- and injected with %I, so a hostile payload cannot reach another table or
-- inject SQL. Column mapping/typing goes through jsonb_populate_record, so a
-- payload key that isn't a real column is ignored rather than executed.
-- ---------------------------------------------------------------------------

create or replace function public.apply_mutation_batch(p_mutations jsonb)
returns void
language plpgsql
set search_path = public, ebc
as $$
declare
  -- Mirrors packages/sync's SyncTable union: the tables the client may push.
  c_allowed constant text[] := array[
    'transactions', 'transaction_lines', 'payments', 'stock_movements',
    'shifts', 'cash_movements', 'customers',
    'hire_agreements', 'hire_lines', 'hire_returns', 'hire_return_line_events',
    'deposit_ledger', 'reservations', 'reservation_lines',
    'orders', 'order_lines', 'deliveries', 'account_payments',
    'parked_sales', 'audit_log'
  ];
  v_element jsonb;
  v_table   text;
  v_payload jsonb;
  v_columns text;
begin
  if p_mutations is null or jsonb_typeof(p_mutations) <> 'array' then
    raise exception 'apply_mutation_batch expects a JSON array of {table, payload}'
      using errcode = 'invalid_parameter_value';
  end if;

  for v_element in select * from jsonb_array_elements(p_mutations)
  loop
    v_table   := v_element ->> 'table';
    v_payload := v_element -> 'payload';

    if v_table is null or not (v_table = any (c_allowed)) then
      raise exception 'apply_mutation_batch: table % is not allowed', coalesce(v_table, '<null>')
        using errcode = 'insufficient_privilege';
    end if;

    if v_payload is null or jsonb_typeof(v_payload) <> 'object' then
      raise exception 'apply_mutation_batch: payload for % must be a JSON object', v_table
        using errcode = 'invalid_parameter_value';
    end if;

    -- Insert only the columns the payload actually supplied, and never a
    -- GENERATED column (transaction_lines.line_total_cents is computed by the
    -- database and rejects any supplied value). Everything omitted falls back
    -- to its column default. Payload keys that aren't real columns are simply
    -- not selected here, so a malformed extra field can't reach SQL.
    select string_agg(format('%I', a.attname), ', ' order by a.attnum)
      into v_columns
      from pg_attribute a
     where a.attrelid = format('public.%I', v_table)::regclass
       and a.attnum > 0
       and not a.attisdropped
       and a.attgenerated = ''
       and v_payload ? a.attname;

    if v_columns is null then
      raise exception 'apply_mutation_batch: payload for % supplied no writable columns', v_table
        using errcode = 'invalid_parameter_value';
    end if;

    -- A retried batch after a lost ack must be a no-op, not a duplicate-key
    -- failure: ids are client-generated UUIDv7s (CLAUDE.md rule 8), so the
    -- row that is already there is the same row. Matches the single-row push
    -- path's existing unique-violation-means-success handling.
    execute format(
      'insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1) on conflict do nothing',
      v_table, v_columns, v_columns, v_table
    ) using v_payload;
  end loop;
end;
$$;

comment on function public.apply_mutation_batch(jsonb) is
  'Applies an ordered array of {table, payload} inserts in ONE transaction, so deferred '
  'constraint triggers see a complete cart. See ADR-012.';

revoke all on function public.apply_mutation_batch(jsonb) from public;
grant execute on function public.apply_mutation_batch(jsonb) to authenticated;
