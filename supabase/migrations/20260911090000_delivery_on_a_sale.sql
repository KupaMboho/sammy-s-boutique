-- ---------------------------------------------------------------------------
-- A delivery can belong to a sale, not only to an order.
--
-- Delivery was reachable only by raising a "Courier delivery" order, which is
-- the wrong shape for the common case: someone buys a gown at the counter and
-- wants it sent. Making that a custom-manufacture-style order to collect a fee
-- and an address is ceremony the counter does not need, and it was reported as
-- not making sense in use.
--
-- The fee itself rides on the sale as a `fee` line with fee_kind 'delivery',
-- which already existed — that is the money, and it lands in the takings and on
-- the receipt like any other line. This table keeps what the money cannot: the
-- courier and where it is going.
--
-- order_id becomes nullable and transaction_id joins it, with exactly one of
-- the two set. A delivery belongs to the thing that was sold, and that is
-- either an order or a sale, never both and never neither.
--
-- The R110 floor (OQ13) stays and now has to be stated as a rule rather than a
-- bare number, because a delivery attached to a sale goes through the same
-- check. Nothing here relaxes a confirmed price.
-- ---------------------------------------------------------------------------

alter table public.deliveries
  alter column order_id drop not null,
  add column if not exists transaction_id uuid references public.transactions(id) on delete restrict;

alter table public.deliveries
  add constraint deliveries_owner_ck check (
    (order_id is not null and transaction_id is null)
    or (order_id is null and transaction_id is not null)
  );

create index if not exists deliveries_transaction_idx on public.deliveries (transaction_id);

comment on column public.deliveries.transaction_id is
  'Set when the delivery was arranged at the till against a sale. Exactly one of order_id and transaction_id is set.';

-- destination_address was NOT NULL because an order's courier step always asked
-- for it. At the till it is optional: a customer may be collecting, or the
-- address may follow. The fee and the courier are the part that must be
-- recorded at the moment money changes hands.
alter table public.deliveries alter column destination_address drop not null;

do $$
declare v_bad int;
begin
  select count(*) into v_bad from public.deliveries
  where (order_id is null and transaction_id is null)
     or (order_id is not null and transaction_id is not null);
  if v_bad > 0 then
    raise exception 'deliveries_owner_ck: % existing row(s) would not satisfy it', v_bad;
  end if;
end
$$;
