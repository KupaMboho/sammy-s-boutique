-- ---------------------------------------------------------------------------
-- A quotation can carry a discount, the way a sale already can.
--
-- Checkout has had "Take an amount off" since OQ26 — a manager authorises and
-- enters the figure themselves. An order had no equivalent, so a negotiated
-- price on a bulk institution order had to be faked by editing unit prices line
-- by line, which loses what the gown actually costs and what was given away.
--
-- Delivery needs no column. `deliveries` already hangs off an order
-- (20260911090000 made it hang off a sale too), and its fee_cents is the one
-- place that figure lives; denormalising it here would let the two disagree.
--
-- quote_total_cents stays what it has always been: what the customer pays.
-- Lines, less this discount, plus any delivery. balance_due_cents is generated
-- from it, so the balance follows without touching that definition.
-- ---------------------------------------------------------------------------

alter table public.orders
  add column if not exists discount_cents bigint not null default 0;

alter table public.orders
  add constraint orders_discount_ck check (discount_cents >= 0);

comment on column public.orders.discount_cents is
  'Amount taken off the line subtotal, approved by a manager (OQ26). Already '
  'reflected in quote_total_cents; kept separately so a quotation can show what '
  'was given away rather than burying it in the unit prices.';
