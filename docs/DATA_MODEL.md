# Data model

The device schema is `apps/mobile/lib/db/schema.ts` (v4: v1, plus `sale_lines.cost_source` (v2,
ADR-012), `sales.closed_at` (v3, ADR-016), and `sales.receipt_no` no longer unique (v4, ADR-017)).
The Postgres schema, `supabase/migrations/`, mirrors it column for column, adding `owner_id` (RLS key)
and `server_updated_at` (pull cursor); `packages/sync/src/serverSchema.test.ts` keeps them in step.
Postgres uses `boolean`, `date` and `timestamptz` where the device stores 0/1 and text; the sync client
converts (`packages/sync/src/rows.ts`).

## Conventions

- Shared columns on every synced table: `id`, `created_at`, `updated_at`, `deleted_at`, `device_id`.
- Money: integer cents, currency in the column name (`sell_price_usd_cents`, `list_cost_zar_cents`).
- FX: `zar_per_usd_e4` integer (18.00 → 180000).
- Booleans: INTEGER 0/1. Timestamps: UTC ISO-8601 text. No REAL columns (a test enforces this).
- No foreign keys on the device (sync delivers rows in any order); integrity is checked in core/server.

## Tables

| Table                         | Purpose                                                                                                                                                                      | Sync rule                                  |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `settings`                    | Business name, tagline, receipt footer, default FX rate, low-stock default. One row.                                                                                         | last write wins                            |
| `fx_rates`                    | History of rates Sammy set.                                                                                                                                                  | insert-only                                |
| `categories`                  | Gels, Prep & bonding, Acrylic, Tools, Files & brushes, Tips, Nail art, Other.                                                                                                | last write wins                            |
| `products`                    | Name, brand code, variant, sell price (null = to confirm), supplier list cost (ZAR), avg cost cache, pack size, reorder level, photo, barcode (reserved), `needs_review`.    | last write wins                            |
| `price_rules`                 | Multi-buy: `buy_qty` for `bundle_price_usd_cents` (e.g. 2 for $3.00).                                                                                                        | last write wins                            |
| `suppliers`, `customers`      | Contacts. Customer totals and balances are derived, not stored.                                                                                                              | last write wins                            |
| `purchases`, `purchase_lines` | Stock bought in ZAR at a recorded rate; packs → units; extra costs allocated; landed USD unit cost.                                                                          | header: forward status; lines: insert-only |
| `sales`, `sale_lines`         | `kind` sale/layby/credit; status; `closed_at` (lay-by hand-over/cancel, ADR-016); snapshot price and cost per line, with `cost_source` (ADR-012). Discount storage: ADR-013. | header: forward status; lines: insert-only |
| `payments`                    | Many per sale; cash/ecocash/card/bank_transfer/other; tendered + change for cash; refunds negative.                                                                          | insert-only                                |
| `refunds`, `refund_lines`     | Reason, amount, whether stock returns.                                                                                                                                       | insert-only                                |
| `stock_movements`             | Append-only ledger: opening, purchase, sale, refund, void, adjust_count, damaged, expired, personal_use, layby_reserve/release, purchase_void.                               | insert-only                                |
| `expenses`                    | Transport, data/airtime, packaging, stock transport, other.                                                                                                                  | last write wins                            |
| `cash_ups`                    | Expected vs counted cash per day.                                                                                                                                            | insert-only                                |

Local-only: `_outbox` (pending pushes), `_watermarks` (pull cursors), `_device` (device id, receipt
prefix/sequence, seed import time), `_sync_conflicts` (LWW losers, for visibility).

## Derived values (never stored as truth)

- **Stock on hand** = Σ movements except lay-by reservations. **Reserved** = −Σ `layby_reserve`/`layby_release`. **Available** = on hand − reserved (ADR-016).
- **Average cost** = weighted average over inbound movements (ADR-011).
- **Customer balance / lay-by balance** = sale total − refunds − Σ payments (ADR-016).
- **Every dashboard number**, from sales, lines, payments, refunds, expenses.
