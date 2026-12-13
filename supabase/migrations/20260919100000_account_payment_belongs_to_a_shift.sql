-- ---------------------------------------------------------------------------
-- Cash taken against an order has to be in the drawer count.
--
-- An order payment writes an account_payments row and nothing else — no
-- payments row, no cash_movements row. The shift cash-up sums `payments`
-- joined to `transactions` by shift_id, so a customer paying R500 cash toward
-- a custom order put R500 in the drawer that the reconciliation never expected.
-- The till reads over by exactly that amount at close, and the cashier is left
-- explaining a variance they did not cause.
--
-- Live today on custom orders. Lay-buy makes it routine rather than occasional,
-- which is how it came to light.
--
-- shift_id is nullable on purpose: a payment recorded in the portal has no
-- shift behind it, and inventing one would put office money in a till.
-- ---------------------------------------------------------------------------

alter table public.account_payments
  add column if not exists shift_id uuid references public.shifts(id) on delete restrict;

create index if not exists account_payments_shift_idx on public.account_payments (shift_id);

comment on column public.account_payments.shift_id is
  'The till session that received this money, when it was taken at a counter. '
  'Null for a payment recorded in the portal. Cash rows with a shift are '
  'expected in that shift''s drawer count — as money on account, never as a sale.';
