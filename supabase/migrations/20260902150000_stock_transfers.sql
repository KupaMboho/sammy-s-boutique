-- ---------------------------------------------------------------------------
-- Branch-to-branch stock transfers (ADR-017).
--
-- One branch runs short and another has spare. Recording that as a single
-- movement would be wrong twice over: it spans two stores, which no session but
-- an owner's can write, and it would show the gowns arriving at the moment they
-- left — while they are in fact in a car on the N1.
--
-- So a transfer is a handshake of two independently recorded events:
--
--   1. the sending branch records what left      -> stock_movements 'transfer_out'
--   2. the receiving branch records what arrived -> stock_movements 'transfer_in'
--
-- Between the two the goods are *in transit*: gone from the sender's shelf,
-- not yet on the receiver's. That is the honest state, and it is the state a
-- single combined write would have hidden.
--
-- It also means neither branch ever writes to the other's stock. RLS enforces
-- that: the sender may create and cancel, the receiver may only receive.
-- Discrepancies survive rather than being reconciled away — qty_received is
-- recorded as counted, so five sent and four arrived stays visible as a
-- shortfall instead of quietly becoming four sent.
-- ---------------------------------------------------------------------------

create table public.stock_transfers (
  id                      uuid primary key default ebc.uuid_v7(),
  -- The sending branch. Named store_id, not from_store_id, so Hard Rule 7's
  -- "every transactional table carries store_id" holds and the shared helpers
  -- keep working.
  store_id                uuid not null references public.stores(id) on delete restrict,
  to_store_id             uuid not null references public.stores(id) on delete restrict,
  reference               text not null,
  status                  ebc.transfer_status not null default 'sent',
  note                    text,
  sent_at                 timestamptz not null,
  sent_by_staff_id        uuid references public.staff(id) on delete set null,
  received_at             timestamptz,
  received_by_staff_id    uuid references public.staff(id) on delete set null,
  cancelled_at            timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  constraint stock_transfers_not_self check (store_id <> to_store_id),
  constraint stock_transfers_reference_unique unique (store_id, reference)
);

create table public.stock_transfer_lines (
  id            uuid primary key default ebc.uuid_v7(),
  store_id      uuid not null references public.stores(id) on delete restrict,
  transfer_id   uuid not null references public.stock_transfers(id) on delete cascade,
  variant_id    uuid not null references public.product_variants(id) on delete restrict,
  qty_sent      integer not null check (qty_sent > 0),
  -- Null until the receiving branch counts it in. Nullable rather than
  -- defaulting to 0 so "not yet received" is distinguishable from "received,
  -- none arrived" — the second is a loss worth investigating, the first is not.
  qty_received  integer check (qty_received >= 0),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint stock_transfer_lines_unique unique (transfer_id, variant_id)
);

create index stock_transfers_inbound_idx on public.stock_transfers (to_store_id, status);
create index stock_transfer_lines_transfer_idx on public.stock_transfer_lines (transfer_id);

-- ---------------------------------------------------------------------------
-- RLS. These are the only tables in the system a second store may legitimately
-- read, so the standard helper does not fit: both ends need to see the transfer,
-- but each may only write its own half.
-- ---------------------------------------------------------------------------
alter table public.stock_transfers enable row level security;
alter table public.stock_transfer_lines enable row level security;

-- Both branches see it. Without this the receiver could not know stock was
-- coming, which is the whole point.
create policy stock_transfers_select on public.stock_transfers for select to authenticated
  using (ebc.can_access_store(store_id) or ebc.can_access_store(to_store_id));

-- Only the sender creates one; you cannot send stock out of someone else's shop.
create policy stock_transfers_insert on public.stock_transfers for insert to authenticated
  with check (ebc.can_access_store(store_id) and store_id <> to_store_id);

-- Either end may update, because both act on it: the sender cancels what has
-- not arrived, the receiver marks it received. Which of those a caller may
-- actually do is enforced below, not here.
create policy stock_transfers_update on public.stock_transfers for update to authenticated
  using (ebc.can_access_store(store_id) or ebc.can_access_store(to_store_id))
  with check (ebc.can_access_store(store_id) or ebc.can_access_store(to_store_id));

create policy stock_transfer_lines_select on public.stock_transfer_lines for select to authenticated
  using (
    exists (
      select 1 from public.stock_transfers t
      where t.id = transfer_id
        and (ebc.can_access_store(t.store_id) or ebc.can_access_store(t.to_store_id))
    )
  );

create policy stock_transfer_lines_insert on public.stock_transfer_lines for insert to authenticated
  with check (
    exists (select 1 from public.stock_transfers t where t.id = transfer_id and ebc.can_access_store(t.store_id))
  );

create policy stock_transfer_lines_update on public.stock_transfer_lines for update to authenticated
  using (
    exists (
      select 1 from public.stock_transfers t
      where t.id = transfer_id
        and (ebc.can_access_store(t.store_id) or ebc.can_access_store(t.to_store_id))
    )
  )
  with check (
    exists (
      select 1 from public.stock_transfers t
      where t.id = transfer_id
        and (ebc.can_access_store(t.store_id) or ebc.can_access_store(t.to_store_id))
    )
  );

-- ---------------------------------------------------------------------------
-- The handshake, enforced.
--
-- RLS can say "these two branches may touch this row" but not "the receiver may
-- only ever move it to received". Without this, a sending branch could mark its
-- own transfer received and credit stock to a shop that never saw it.
-- ---------------------------------------------------------------------------
create or replace function ebc.guard_transfer_transition()
returns trigger
language plpgsql
security definer
set search_path = public, ebc
as $$
begin
  if new.status = old.status then
    return new;
  end if;

  if old.status <> 'sent' then
    raise exception 'stock transfer % is already %, and cannot change again', old.id, old.status;
  end if;

  if new.status = 'received' and not ebc.can_access_store(old.to_store_id) then
    raise exception 'only the receiving branch may mark a transfer received';
  end if;

  if new.status = 'cancelled' and not ebc.can_access_store(old.store_id) then
    raise exception 'only the sending branch may cancel a transfer';
  end if;

  return new;
end;
$$;

create trigger stock_transfers_transition
  before update on public.stock_transfers
  for each row execute function ebc.guard_transfer_transition();

comment on table public.stock_transfers is
  'Stock moving between branches. Two recorded events, not one: what left the sender, and what the receiver counted in. Between them the goods are in transit.';
