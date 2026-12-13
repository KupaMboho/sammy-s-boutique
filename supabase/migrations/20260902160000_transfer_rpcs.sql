-- ---------------------------------------------------------------------------
-- Sending and receiving a transfer, atomically (ADR-017).
--
-- Each half touches three things at once: the transfer, its lines, and the
-- stock ledger. Done as separate client calls, a failure between them leaves
-- stock deducted from a branch with no transfer to explain it — the shop is
-- short and nothing says why. So each half is one function, one transaction.
--
-- Both are SECURITY INVOKER on purpose. They run as the caller, so every RLS
-- policy and the transition trigger still apply: these functions are a way to
-- do several permitted things atomically, never a way to do something the
-- caller could not do alone.
-- ---------------------------------------------------------------------------

-- The branch the caller is acting as. For a manager that is their own; for an
-- owner it is whichever branch they have selected, so an owner viewing THE GOWN
-- FACTORY sends *from* there rather than from whatever their JWT happens to say.
create or replace function ebc.acting_store_id()
returns uuid
language sql
stable
as $$
  select coalesce(ebc.active_store_id(), ebc.auth_store_id());
$$;

create or replace function public.send_stock_transfer(
  p_to_store_id uuid,
  p_reference   text,
  p_note        text,
  p_lines       jsonb
)
returns uuid
language plpgsql
as $$
declare
  v_from     uuid := ebc.acting_store_id();
  v_staff    uuid;
  v_transfer uuid;
  v_line     jsonb;
  v_variant  uuid;
  v_qty      integer;
  v_at       timestamptz := now();
begin
  if v_from is null then
    raise exception 'No branch in scope — an owner must select one before sending stock';
  end if;
  if p_to_store_id = v_from then
    raise exception 'A branch cannot transfer stock to itself';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'A transfer needs at least one line';
  end if;

  select id into v_staff from public.staff
  where auth_user_id = auth.uid() and store_id = v_from
  limit 1;

  insert into public.stock_transfers (store_id, to_store_id, reference, note, sent_at, sent_by_staff_id)
  values (v_from, p_to_store_id, p_reference, nullif(btrim(coalesce(p_note, '')), ''), v_at, v_staff)
  returning id into v_transfer;

  for v_line in select * from jsonb_array_elements(p_lines)
  loop
    v_variant := (v_line ->> 'variant_id')::uuid;
    v_qty     := (v_line ->> 'qty')::integer;

    if v_qty is null or v_qty <= 0 then
      raise exception 'Every line needs a quantity above zero';
    end if;

    insert into public.stock_transfer_lines (store_id, transfer_id, variant_id, qty_sent)
    values (v_from, v_transfer, v_variant, v_qty);

    -- The stock leaves now. It does not arrive until the other branch counts it
    -- in, which is the whole point of recording these separately.
    insert into public.stock_movements
      (store_id, variant_id, reason, qty_delta, source_table, source_id, staff_id, occurred_at, note)
    values
      (v_from, v_variant, 'transfer_out', -v_qty, 'stock_transfers', v_transfer, v_staff, v_at,
       'Transfer ' || p_reference);
  end loop;

  return v_transfer;
end;
$$;

create or replace function public.receive_stock_transfer(
  p_transfer_id uuid,
  p_lines       jsonb
)
returns void
language plpgsql
as $$
declare
  v_to      uuid;
  v_ref     text;
  v_staff   uuid;
  v_line    jsonb;
  v_variant uuid;
  v_qty     integer;
  v_at      timestamptz := now();
begin
  select to_store_id, reference into v_to, v_ref
  from public.stock_transfers where id = p_transfer_id;

  if v_to is null then
    raise exception 'No such transfer';
  end if;

  select id into v_staff from public.staff
  where auth_user_id = auth.uid() and store_id = v_to
  limit 1;

  for v_line in select * from jsonb_array_elements(p_lines)
  loop
    v_variant := (v_line ->> 'variant_id')::uuid;
    v_qty     := (v_line ->> 'qty_received')::integer;

    if v_qty is null or v_qty < 0 then
      raise exception 'Every line needs a received quantity of zero or more';
    end if;

    -- Recorded as counted, never as sent. Five sent and four arrived stays a
    -- visible shortfall instead of quietly becoming four sent.
    update public.stock_transfer_lines
    set qty_received = v_qty, updated_at = v_at
    where transfer_id = p_transfer_id and variant_id = v_variant;

    -- Zero arrived is a real answer and must not write a no-op movement.
    if v_qty > 0 then
      insert into public.stock_movements
        (store_id, variant_id, reason, qty_delta, source_table, source_id, staff_id, occurred_at, note)
      values
        (v_to, v_variant, 'transfer_in', v_qty, 'stock_transfers', p_transfer_id, v_staff, v_at,
         'Transfer ' || v_ref);
    end if;
  end loop;

  -- Last, so a failure above leaves the transfer open to be received again
  -- rather than closed with stock that never landed. The trigger enforces that
  -- only the receiving branch may do this.
  update public.stock_transfers
  set status = 'received', received_at = v_at, received_by_staff_id = v_staff, updated_at = v_at
  where id = p_transfer_id;
end;
$$;

comment on function public.send_stock_transfer(uuid, text, text, jsonb) is
  'Records stock leaving the acting branch for another. Atomic: transfer, lines and ledger, or none.';
comment on function public.receive_stock_transfer(uuid, jsonb) is
  'Records what the receiving branch actually counted in, and closes the transfer.';
