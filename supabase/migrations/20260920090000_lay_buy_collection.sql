-- ---------------------------------------------------------------------------
-- The sale that a collected lay-buy became.
--
-- Collecting is where a lay-buy stops being money held and becomes revenue:
-- the hold is released, the gown leaves on a real sale transaction, and the
-- order is done. Without a link between the two, a collected lay-buy and the
-- sale that recognised its money are separate facts that nothing joins —
-- which is exactly the question an audit asks.
--
-- Nullable: an order that has not been collected has no sale behind it, and
-- most orders never will be lay-buys at all.
-- ---------------------------------------------------------------------------

alter table public.orders
  add column if not exists collected_transaction_id uuid
    references public.transactions(id) on delete restrict;

create index if not exists orders_collected_txn_idx
  on public.orders (collected_transaction_id);

comment on column public.orders.collected_transaction_id is
  'The sale raised when this order was collected. Set for a lay-buy at '
  'collection, when its instalments stop being a liability and become revenue.';
