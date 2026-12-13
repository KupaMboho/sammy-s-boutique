-- ---------------------------------------------------------------------------
-- Where a customer pays a branch.
--
-- A quotation and an invoice ask for money, and until now neither said where
-- to send it. A receipt does not need this — it is proof money already
-- arrived — so these are joined onto the documents, not onto the store block
-- every till receipt carries.
--
-- A table rather than columns on `stores`, because a branch can bank with more
-- than one: EBC GOWNS FLORIDA takes payment into both Nedbank and Capitec, and
-- a customer offered only one of them is a customer who pays into an account
-- the shop did not mean to offer. `sort_order` keeps the branch's own reading
-- order — the first account listed is the one most people will use.
--
-- Mutable, unlike hire_policies and lay_buy_policies. Those are agreements a
-- customer entered into and must not be rewritten underneath them; a bank
-- account is contact detail, like an address. When a branch changes bank the
-- old number must stop appearing on documents, not live on beside the new one.
--
-- `account_type` is nullable and means "the branch never told us". Only the FNB
-- accounts were given as Cheque. Printing "Cheque" on the others would be a
-- guess on a customer's document (Hard Rule 2), so NULL prints nothing.
--
-- No rows are created here. The details are real business data supplied by the
-- owner, not seed data, and are loaded separately (Hard Rule 1).
-- ---------------------------------------------------------------------------

create table if not exists public.bank_accounts (
  id             uuid primary key default ebc.uuid_v7(),
  store_id       uuid not null references public.stores(id) on delete restrict,
  bank_name      text not null,
  account_name   text not null,
  account_number text not null,
  branch_code    text not null,
  -- "Cheque", "Savings". NULL means unstated, never assumed.
  account_type   text,
  -- The order the branch wants them read on a document.
  sort_order     integer not null default 0,
  -- Retired rather than deleted: a document issued last month referenced this
  -- account, and the row explains a payment that already landed.
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint bank_accounts_bank_name_ck      check (length(btrim(bank_name)) > 0),
  constraint bank_accounts_account_name_ck   check (length(btrim(account_name)) > 0),
  constraint bank_accounts_account_number_ck check (length(btrim(account_number)) > 0),
  constraint bank_accounts_branch_code_ck    check (length(btrim(branch_code)) > 0)
);

select ebc.apply_store_rls('bank_accounts');

create index if not exists bank_accounts_store_idx
  on public.bank_accounts (store_id, sort_order, created_at);

comment on table public.bank_accounts is
  'Accounts a branch takes payment into, printed on quotations and invoices. '
  'Not on receipts: a receipt is proof money arrived, not a request for it.';

comment on column public.bank_accounts.account_type is
  'Cheque/Savings, or NULL when the branch never stated one. Never guessed.';
