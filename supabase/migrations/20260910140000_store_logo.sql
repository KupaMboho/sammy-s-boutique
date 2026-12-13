-- ---------------------------------------------------------------------------
-- Each branch's logo, for its receipts, quotations and invoices.
--
-- Stored as a data URI on the branch row rather than a path into storage,
-- because a receipt has to print with the network off. A hosted image would be
-- a broken picture box on every offline receipt — at the counter, in front of
-- the customer — and receipts are the one thing that must never depend on a
-- connection (CLAUDE.md rule 10).
--
-- `stores` already syncs to every tablet at "full" scope, so the logo reaches
-- the till with no new machinery, and it is scoped by the same RLS as the rest
-- of the branch record.
--
-- Sized on the way in rather than trusted: the upload in the portal caps the
-- longest edge, so a 9 000-pixel original becomes a few tens of kilobytes. A
-- full-resolution photo here would be pulled by every device on every change
-- to the row.
-- ---------------------------------------------------------------------------

alter table public.stores
  add column if not exists logo_data_uri text;

comment on column public.stores.logo_data_uri is
  'The branch logo as a data URI, so receipts print it offline. Null means the receipt falls back to the trading name alone.';
