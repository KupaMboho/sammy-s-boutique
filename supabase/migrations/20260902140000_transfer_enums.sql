-- ---------------------------------------------------------------------------
-- Enum values for branch-to-branch stock transfers (ADR-017).
--
-- Deliberately in their own migration. Postgres will not let a newly added enum
-- value be *used* in the same transaction that added it, so the tables and
-- policies that reference these live in the next file. Splitting them is the
-- difference between a migration that applies and one that fails on a fresh
-- database while appearing fine on this one.
--
-- `apply_stock_movement` needs no change: its default branch already applies
-- qty_delta straight to qty_on_hand, which is exactly right for a transfer —
-- negative as stock leaves the sending branch, positive as it arrives.
-- ---------------------------------------------------------------------------

alter type ebc.stock_reason add value if not exists 'transfer_out';
alter type ebc.stock_reason add value if not exists 'transfer_in';

do $$
begin
  if not exists (select 1 from pg_type where typname = 'transfer_status') then
    create type ebc.transfer_status as enum ('sent', 'received', 'cancelled');
  end if;
end
$$;
