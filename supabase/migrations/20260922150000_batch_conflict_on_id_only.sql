-- ---------------------------------------------------------------------------
-- A batch must not silently drop a row it could not insert.
--
-- apply_mutation_batch ended every insert with a bare `on conflict do nothing`.
-- The intent was narrow and correct: a batch retried after a lost ack carries
-- the same client-generated UUIDv7s, so re-inserting the same row must be a
-- no-op rather than a duplicate-key failure.
--
-- But `on conflict do nothing` with no target swallows a conflict on ANY unique
-- index, not just the primary key. `transactions` also has
-- UNIQUE (store_id, device_reference). So a transaction carrying a *different*
-- id but a reference already taken was silently skipped — and then its own
-- transaction_lines, inserted moments later in the same batch, failed with:
--
--   insert or update on table "transaction_lines" violates foreign key
--   constraint "transaction_lines_transaction_id_fkey"
--
-- which points at the child and says nothing about the real problem. The batch
-- rolls back, retries for ever, and the error names the wrong table. A till at
-- EBC GOWNS FLORIDA sat on exactly that for ten attempts.
--
-- Narrowing the target to (id) keeps the lost-ack behaviour — same id, still a
-- no-op — while a genuine duplicate reference now raises a unique violation on
-- the row that actually has the problem. That is recoverable; an FK error on a
-- child of a row that was never inserted is not.
--
-- Every table in the allowlist has an `id` primary key, checked before this was
-- written.
-- ---------------------------------------------------------------------------

create or replace function public.apply_mutation_batch(p_mutations jsonb)
returns void
language plpgsql
set search_path = public, ebc
as $$
declare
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

    -- `on conflict (id)`, not a bare `on conflict`. See the header.
    execute format(
      'insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1) on conflict (id) do nothing',
      v_table, v_columns, v_columns, v_table
    ) using v_payload;
  end loop;
end;
$$;

comment on function public.apply_mutation_batch(jsonb) is
  'Applies an ordered array of {table, payload} inserts in ONE transaction, so deferred '
  'constraint triggers see a complete cart (ADR-012). Conflicts are ignored on the primary '
  'key only: a retry after a lost ack is a no-op, but a row clashing on another unique index '
  'raises rather than vanishing and breaking its own children.';
