# Sammy's Boutique POS — Build Plan (for approval)

Status: **approved 2026-12-13.** Phases 0–5 complete (code; device acceptance pending; Supabase project to create, see docs/SUPABASE_SETUP.md). Decisions in §8 are answered; details in DECISIONS.md.

Changes made while building Phase 0: `products.list_cost_zar_cents` added (supplier list cost, pre-fills
purchases and opening stock); receipt sequence moved from `settings` to the local `_device` table (it is
per device, ADR-004); NativeWind dropped (ADR-003).
Baseline: forked from the EBC Gowns POS (same stack, same author). This plan says what is kept, what is
cut, and what is new.

---

## 1. Architecture summary

```
┌──────────────── Android phone / tablet (Expo app) ────────────────┐
│  Screens (Expo Router)  →  hooks  →  repositories (SQL)           │
│                                  ↘                                 │
│  packages/core (pure TS: money, pricing, FX, WAC, stock, reports)  │
│                                  ↘                                 │
│  SQLite (source of truth)  +  _outbox table  ← writeLocal()        │
│                     ↕ packages/sync (push outbox, pull watermark)  │
└──────────────────────────────┬─────────────────────────────────────┘
                               │ HTTPS when online
┌──────────────────────────────▼─────────────────────────────────────┐
│ Supabase: Postgres (+RLS by owner_id), Auth (1 user), Storage       │
│ (product photos), RPC apply_mutation_batch (atomic sale push)       │
└─────────────────────────────────────────────────────────────────────┘
```

- **The device is authoritative for its own writes.** Every write goes to SQLite and the outbox in one
  SQLite transaction (`writeLocal`, kept from EBC). The sync engine pushes when online and pulls rows
  changed since a per-table watermark (server-assigned `server_updated_at`).
- **Money maths lives only in `packages/core`**, unit tested. The UI formats; it never calculates.
- **Derived, never stored-and-edited:** stock on hand, weighted average cost, customer balances, lay-by
  balances, dashboard metrics. Cached values (e.g. `products.avg_cost_usd_cents`) are recomputed from the
  ledger and are never the thing that syncs authoritatively (see §4).

### Kept from EBC (reused as-is or lightly adapted)

| Area                                                   | Files                                                  | Change                                                           |
| ------------------------------------------------------ | ------------------------------------------------------ | ---------------------------------------------------------------- |
| Monorepo, Turbo, pnpm, ESLint, Prettier, strict TS, CI | root                                                   | rename done; drop RLS-guard job's EBC specifics                  |
| Money                                                  | `packages/core/src/money.ts`                           | ZAR wording → generic `Cents`, add `formatUsd`/`formatZar`       |
| CSV, HTML escaping, receipt HTML, WhatsApp text        | `core/csv.ts`, `html.ts`, `receipt.ts`, `whatsapp.ts`  | restyle, USD                                                     |
| Discount maths, cart totals, void, refund              | `core/discount.ts`, `cart.ts`, `void.ts`, `refund.ts`  | drop hire/deposit branches                                       |
| Stock ledger derivation                                | `core/stock.ts`                                        | add types, reserve/release                                       |
| Sync engine + outbox + backoff + watermark             | `packages/sync/*`                                      | new table list; LWW for mutable rows (§4)                        |
| Local DB + migrations via `PRAGMA user_version`        | `apps/pos/lib/db/*`                                    | new schema (§3)                                                  |
| `writeLocal`, SyncProvider, status indicator           | `apps/pos/lib/sync/*`                                  | table list                                                       |
| PIN unlock (bcryptjs)                                  | `PinUnlockScreen`, `core/auth.ts`                      | single owner PIN + biometrics                                    |
| Design tokens                                          | `packages/ui/tokens.ts`                                | new palette (§7)                                                 |
| Receipt to PDF / share                                 | `expo-print`, `expo-sharing`, `expo-file-system` (CSV) | —                                                                |
| Printer transport interface                            | `apps/pos/lib/printing/transport.ts`                   | kept as an interface only, so a Bluetooth printer drops in later |

### Cut (EBC-only)

Gown hire, deposits, institutions/regalia, faculties, branches/multi-store, stock transfers, orders,
reservations, shifts with multiple cashiers, staff roles, ESC/POS + `react-native-bluetooth-classic`,
the 40+ EBC Supabase migrations (replaced by a fresh baseline), `media/` EBC assets, `data/catalogue/`.

### `apps/admin` (web) and Vercel — **needs your decision**

The brief is mobile-only, but you said you'll host on Vercel. In EBC, Vercel hosts the React admin
portal. Options:

1. **Install page only (recommended for v1):** a tiny static page on Vercel with the APK download link,
   install steps for Sammy, and the privacy note. Cheap, no new features.
2. **Read-only web dashboard:** the Phase 3 reports in a browser on a laptop, reading Supabase. Reuses
   the EBC admin shell, but it is extra scope and needs Supabase online (no offline).
3. **Expo web build of the app itself:** not recommended; SQLite offline on web is weak.

Until you choose, `apps/admin` stays in the repo untouched (renamed only).

---

## 2. Folder structure (target)

```
sammys-boutique/
├─ apps/
│  ├─ mobile/                 (renamed from apps/pos)
│  │  ├─ app/                 Expo Router routes (see §5)
│  │  ├─ components/          ui primitives + feature components
│  │  ├─ lib/
│  │  │  ├─ db/               schema.ts (migrations), index.ts, repositories/*
│  │  │  ├─ sync/             SyncProvider, writeLocal, remoteClient, localStore
│  │  │  ├─ auth/             pinLock, biometrics, supabase session
│  │  │  ├─ receipts/         pdf.ts, share.ts, text.ts
│  │  │  └─ seed/             first-run CSV import
│  │  ├─ assets/              icon, adaptive icon, sb-monogram.svg
│  │  └─ test/
│  └─ web/                    (only if option 1 or 2 above; otherwise removed)
├─ packages/
│  ├─ core/
│  │  ├─ src/  money, fx, pricing (multi-buy), cart, payments (split/change), wac, stock,
│  │  │        sales (void/refund), layby, credit, reports/*, receipt, whatsapp, csv, schemas (zod)
│  │  └─ seed/products.csv
│  ├─ sync/                   unchanged engine, new table registry
│  ├─ ui/                     tokens
│  └─ db/                     generated Supabase types
├─ supabase/migrations/       fresh baseline (EBC migrations deleted)
├─ docs/  ARCHITECTURE.md, DATA_MODEL.md, DECISIONS.md, USER_GUIDE.md, PLAN.md, OPEN_QUESTIONS.md
└─ .github/workflows/ci.yml
```

---

## 3. Schema

### Conventions (both databases)

- Every table: `id uuid` (v7, device-generated), `created_at`, `updated_at`, `deleted_at` (soft delete),
  `device_id`. Server adds `owner_id uuid` (= auth user, RLS key) and `server_updated_at` (set by trigger,
  the pull watermark; the device clock is never trusted for sync ordering).
- Money: `*_cents bigint` (USD unless the column says `zar`). Never floats.
- FX rate stored as an integer: **`zar_per_usd_e4`** = ZAR per 1 USD × 10 000 (18.00 → `180000`).
  `usd_cents = round_half_up(zar_cents × 10000 / zar_per_usd_e4)`, implemented once in `core/fx.ts`.
- Quantities: integer units. Packs are converted to units at entry (`packs × pack_size`).
- Enums are `text` with `check` constraints (easy to mirror in SQLite).
- Timezone: Africa/Harare (UTC+2, no DST); store UTC.

### Postgres (Supabase) — baseline migration

```sql
-- shared columns, repeated per table via a helper in the migration
--   id uuid primary key, owner_id uuid not null default auth.uid() references auth.users,
--   device_id text not null, created_at timestamptz not null, updated_at timestamptz not null,
--   deleted_at timestamptz, server_updated_at timestamptz not null default now()

create table settings (            -- one row per owner
  <shared>,
  business_name text not null default 'Sammy''s Boutique',
  tagline text not null default 'Nail supplies, delivered.',
  receipt_footer text,
  phone text,
  default_zar_per_usd_e4 integer not null default 180000 check (default_zar_per_usd_e4 > 0),
  low_stock_default integer not null default 3,
  next_receipt_seq integer not null default 1        -- per-device prefix avoids clashes (see §4)
);

create table fx_rates (
  <shared>,
  effective_date date not null,
  zar_per_usd_e4 integer not null check (zar_per_usd_e4 > 0),
  note text
);

create table categories (
  <shared>, name text not null, sort_order integer not null default 0
);

create table products (
  <shared>,
  category_id uuid references categories,
  name text not null,
  brand_code text,                       -- 'BG', 'BG-157', '6471'
  variant text,                          -- size / colour
  sell_price_usd_cents bigint check (sell_price_usd_cents >= 0),   -- null = "price to confirm", not sellable
  avg_cost_usd_cents bigint,             -- cache only, recomputed from ledger (§4)
  pack_size integer not null default 1 check (pack_size > 0),
  reorder_level integer,
  photo_path text,                       -- Supabase Storage key
  barcode text,                          -- unused in v1; reserved for scanning
  is_active boolean not null default true,
  needs_review boolean not null default false,   -- unconfirmed cost/pack from handwritten list
  review_note text
);

create table price_rules (               -- multi-buy: "2 for $3.00"
  <shared>,
  product_id uuid not null references products,
  buy_qty integer not null check (buy_qty >= 2),
  bundle_price_usd_cents bigint not null check (bundle_price_usd_cents >= 0),
  is_active boolean not null default true
);

create table suppliers (
  <shared>, name text not null, country text, currency text not null default 'ZAR',
  contact_name text, phone text, notes text
);

create table customers (
  <shared>, name text not null, phone text, business_name text, notes text
  -- total_spent / last_purchase / balance are DERIVED in reports, not stored
);

create table purchases (
  <shared>,
  supplier_id uuid references suppliers,
  purchased_on date not null,
  currency text not null default 'ZAR' check (currency in ('ZAR','USD')),
  zar_per_usd_e4 integer not null,
  goods_total_zar_cents bigint not null,
  extra_costs_zar_cents bigint not null default 0,   -- transport, duty: allocated to lines by value
  status text not null default 'received' check (status in ('draft','received','voided')),
  void_reason text,
  note text
);

create table purchase_lines (
  <shared>,
  purchase_id uuid not null references purchases,
  product_id uuid not null references products,
  packs integer not null default 0,
  pack_size integer not null,
  loose_units integer not null default 0,
  units integer generated always as (packs * pack_size + loose_units) stored,
  unit_cost_zar_cents bigint not null,          -- as invoiced
  allocated_extra_zar_cents bigint not null,    -- this line's share of extra costs
  landed_unit_cost_usd_cents bigint not null    -- what the ledger uses
);

create table sales (
  <shared>,
  receipt_no text not null,                     -- e.g. 'P-000123' (device prefix)
  sold_at timestamptz not null,
  customer_id uuid references customers,
  location_note text,
  kind text not null default 'sale' check (kind in ('sale','layby','credit')),
  status text not null check (status in ('completed','open','voided','refunded','partially_refunded','cancelled')),
  subtotal_cents bigint not null,
  line_discount_cents bigint not null default 0,
  cart_discount_cents bigint not null default 0,
  total_cents bigint not null,
  due_date date,                                -- credit / lay-by
  void_reason text,
  unique (owner_id, receipt_no)
);

create table sale_lines (
  <shared>,
  sale_id uuid not null references sales,
  product_id uuid not null references products,
  product_name text not null,                   -- snapshot for receipts
  qty integer not null check (qty > 0),
  unit_price_usd_cents bigint not null,         -- snapshot
  unit_cost_usd_cents bigint not null,          -- snapshot (WAC at time of sale)
  price_rule_id uuid references price_rules,
  multibuy_discount_cents bigint not null default 0,
  line_discount_cents bigint not null default 0,
  line_total_cents bigint not null
);

create table payments (                         -- append-only; refunds are negative rows
  <shared>,
  sale_id uuid not null references sales,
  paid_at timestamptz not null,
  method text not null check (method in ('cash','ecocash','card','bank_transfer','other')),
  amount_cents bigint not null,                 -- amount applied to the sale
  tendered_cents bigint,                        -- cash only
  change_cents bigint,                          -- cash only
  reference text,
  kind text not null default 'payment' check (kind in ('payment','deposit','refund'))
);

create table refunds (
  <shared>, sale_id uuid not null references sales, refunded_at timestamptz not null,
  reason text not null, amount_cents bigint not null, restock boolean not null default true
);
create table refund_lines (
  <shared>, refund_id uuid not null references refunds, sale_line_id uuid not null references sale_lines,
  qty integer not null check (qty > 0), amount_cents bigint not null
);

create table stock_movements (                  -- APPEND-ONLY. Never updated except deleted_at? never.
  <shared>,
  product_id uuid not null references products,
  occurred_at timestamptz not null,
  qty integer not null check (qty <> 0),        -- +in / -out
  type text not null check (type in ('opening','purchase','sale','refund','void',
                                      'adjust_count','damaged','expired','personal_use',
                                      'layby_reserve','layby_release','purchase_void')),
  unit_cost_usd_cents bigint,                   -- set on inbound (purchase/opening)
  ref_table text, ref_id uuid,
  reason text
);

create table expenses (
  <shared>, spent_on date not null,
  category text not null check (category in ('transport','data_airtime','packaging','stock_transport','other')),
  amount_usd_cents bigint not null, method text, note text
);

create table cash_ups (
  <shared>, business_date date not null, expected_cash_cents bigint not null,
  counted_cash_cents bigint not null, variance_cents bigint not null, note text
);

-- RLS on every table: owner_id = auth.uid()  (one policy helper applied in a loop)
-- Triggers: server_updated_at = now() on insert/update; stock_movements/payments reject UPDATE.
-- RPC apply_mutation_batch(jsonb): inserts a sale + lines + payments + movements atomically (kept from EBC).
-- Indexes: (owner_id, server_updated_at) on every table; stock_movements(product_id); sales(sold_at).
```

Lay-bys and credit reuse `sales` (`kind = 'layby' | 'credit'`, `status = 'open'`) + `payments`
(`kind = 'deposit'`). The balance is `total − sum(payments)`, derived. A lay-by writes `layby_reserve`
movements (negative to _available_, not on-hand; see §4). Completion writes the `sale` movements and a
`layby_release`. Cancel writes `layby_release` and records the refund of deposits as a negative payment.

### SQLite (device)

Same tables and columns, with these mechanical differences: `uuid/text/date/timestamptz → TEXT`,
`bigint/integer/boolean → INTEGER`, no `owner_id`, no FKs enforced across sync boundaries (rows can
arrive out of order), `generated` columns computed in core instead. Plus local-only tables:

```sql
_outbox      (kept from EBC: id, table, op, row_id, payload, attempts, next_retry_at, status ...)
_watermarks  (table text primary key, value text)
_device      (device_id, receipt_prefix, pin_hash, biometrics_enabled, created_at)
```

Migrations: `MIGRATIONS[]` array + `PRAGMA user_version` (EBC pattern). v1 = full schema above.

---

## 4. Sync design

Kept: outbox push with exponential backoff, "failed after N retries" surfaced in the UI, watermark pull,
atomic batch RPC for a sale. Changed because Sammy has **two devices** (EBC assumed one):

| Data                                                                                                 | Rule                                                                                                                                                           | Why safe                                                                                                                                                                                                                                   |
| ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `stock_movements`, `payments`, `sale_lines`, `refunds`, `refund_lines`, `purchase_lines`, `cash_ups` | **Insert-only.** Push = `insert … on conflict (id) do nothing`.                                                                                                | Ids are device UUIDs, so both devices' rows simply union. Two devices selling the last unit offline both succeed; stock goes to −1 and shows a "negative stock, recount" badge. We never block a sale on stock she physically has in hand. |
| `products`, `customers`, `suppliers`, `categories`, `price_rules`, `settings`, `expenses`            | **Last-write-wins per row** on `updated_at` (device clock), applied by the server: `update … where excluded.updated_at > current.updated_at`.                  | One person, rarely editing the same product on two devices at once. Losing one of two simultaneous price edits is acceptable; it is logged to `_sync_conflicts` locally for visibility.                                                    |
| `sales`, `purchases` (headers)                                                                       | Insert, then **status transitions only** (`open → completed`, `completed → voided/refunded`). Server accepts a transition only if it is forward.               | A void can't be undone by a stale device.                                                                                                                                                                                                  |
| Avg cost                                                                                             | **Not synced as truth.** Each device recomputes WAC from purchase + opening movements in `occurred_at` order (`core/wac.ts`). `avg_cost_usd_cents` is a cache. | Two devices receiving stock offline would otherwise overwrite each other's average.                                                                                                                                                        |
| Receipt numbers                                                                                      | `<device prefix>-<seq>` (e.g. `P-0042` phone, `T-0007` tablet).                                                                                                | No server sequence needed offline.                                                                                                                                                                                                         |
| Deletes                                                                                              | Soft (`deleted_at`). Financial tables: never deleted; void/refund only.                                                                                        | Rule 7.                                                                                                                                                                                                                                    |

**Auth:** one Supabase user (Sammy). Each device signs in once (email + password or magic link), then the
**PIN/biometric lock** guards the app locally; the Supabase session persists in SecureStore. Offline
unlock never needs the network.

**Backup:** sync _is_ the backup. "Back up now" forces a sync cycle and shows the last successful time.
Reinstall → sign in → full pull rebuilds SQLite. Photos: uploaded to Storage from the outbox, cached
locally.

**Pull order:** reference tables first (categories → products → price_rules → customers → suppliers),
then ledgers, then headers, so FK-like joins resolve on the device.

**Tests (Phase 5):** two simulated devices with in-memory SQLite + a fake remote: same product sold
offline on both; concurrent price edit; void on one device while the other is offline; reinstall from
empty; 300-sale offline day then sync.

---

## 5. Screen map

```
Unlock (PIN / biometric)
└─ Tabs
   ├─ Sell ............ catalogue (search, category chips) | cart (tablet: split view)
   │   ├─ Cart → Customer picker (optional) · location note · line/cart discount
   │   ├─ Pay ......... split tender (cash, EcoCash, card, transfer, other), change due
   │   │   └─ choose: Pay now | Lay-by (deposit) | Credit (pay later)
   │   └─ Receipt ..... Share PDF · Share text (WhatsApp) · New sale
   ├─ Sales ........... today's list → Sale detail → Void (reason) / Refund (lines, reason) / Re-share
   ├─ Stock ........... products (on hand, value at cost, low-stock, needs-review badges)
   │   ├─ Product edit (price, pack size, reorder level, multi-buy rule, photo, confirm cost)
   │   ├─ Receive stock (purchase in ZAR, FX pre-filled, packs → units, extra costs)
   │   ├─ Adjust stock (count / damaged / expired / personal use + reason)
   │   ├─ Opening stock count (guided, one-time)
   │   └─ Restock list → share to WhatsApp
   ├─ Dashboard ....... period picker · KPIs · profit by product/category · best sellers ·
   │   │                slow movers · payment mix · daily trend · top customers · owed to you
   │   ├─ Cash-up (expected vs counted)
   │   └─ Export (CSV per dataset, PDF monthly report)
   └─ More
       ├─ Customers → detail (history, balance) → Record payment · Share balance message
       ├─ Lay-bys & credit (who owes what, due dates)
       ├─ Expenses
       ├─ Suppliers
       └─ Settings (business profile, receipt text, FX rate, PIN/biometrics, sync status,
                    Back up now, import products CSV, review unconfirmed costs)
```

A persistent **"N products need cost review"** banner shows on Sell and Stock until all `needs_review`
flags are cleared.

---

## 6. Phased task list with acceptance criteria

Each phase ends with an installable APK (EAS `preview` profile) and a demo checklist.

### Phase 0 — Foundation

- Rename `apps/pos → apps/mobile`; delete EBC-only code, migrations, media, data (§1 "Cut").
- Rewrite `CLAUDE.md` rules for Sammy; new `docs/` set; ADRs carried over where still true.
- New EAS project (Sammy-specific), app icon + **SB monogram SVG**, splash.
- Tokens: new palette, 48px min tap target, contrast check script.
- SQLite v1 schema, migration runner, repositories skeleton.
- PIN set-up + unlock; biometric unlock (**new dep: `expo-local-authentication`**, see §8).
- `packages/core/seed/products.csv` + first-run import with `needs_review`.
- CI: typecheck, lint, test on every push.

**Accept when:** fresh install asks to set a PIN; the app locks after background > N minutes; 23 seed
products appear with the review banner; products with no confirmed price show "price to confirm" and
cannot be added to a cart; CI is green.

### Phase 1 — Sell (Sammy starts using it here) — built 2026-12-13

Built as listed, plus product add/edit (to price the five unpriced products) and receipt details.
Cost snapshot sources: ADR-012. Discount/refund/void storage: ADR-013.

- Catalogue list/grid, search, category filter; phone single column, tablet split view.
- Cart: steppers, line + cart discount, multi-buy rule applied automatically, optional customer,
  location note.
- Split payment + cash change; complete sale writes sale + lines (price & cost snapshot) + payments +
  `sale` movements in one SQLite transaction.
- Receipt screen: PDF (expo-print) and plain-text share to WhatsApp.
- Sales list, void and refund with reason (reversing movements).
- Opening stock count flow.
- **core tests:** totals, line/cart discount, multi-buy, split payments, change, void/refund reversals.

**Accept when:** a 3-item sale with cash + EcoCash split is completed and shared to WhatsApp in under
15 s (timed on the target phone); airplane mode makes no difference; voiding restores stock; refund of
1 of 3 lines restores 1 line's stock and records a negative payment.

### Phase 2 — Stock & costs — built 2026-12-13

Built as listed, plus purchase void and purchase history. Ledger rules for purchases, voids and the
restock suggestion: ADR-014.

- Suppliers; receive stock in ZAR with FX pre-fill/override, packs → units, extra costs allocated by
  value; landed USD unit cost; WAC recompute.
- Stock adjustments with reasons; low-stock badges; restock list shared to WhatsApp.
- Settings: default FX rate + `fx_rates` history; expenses screen.
- **core tests:** FX conversion & rounding, extra-cost allocation (remainder cents), WAC across
  multiple receipts and after sales, stock derivation for every movement type.

**Accept when:** receiving 2 packs of 12 at R15 with R60 transport at 18.00 gives the hand-calculated
landed cost; the product's average cost updates; the restock list lists every product at/below its
reorder level with suggested packs.

### Phase 3 — Performance dashboard — built 2026-12-13

Built as listed. Counting rules: ADR-015. CSV files via `expo-file-system` (OQ13, approved).
Outstanding credit/lay-by totals show once Phase 4 creates them.

- Period picker (today/week/month/custom); revenue, sales count, average sale, gross profit & margin,
  net profit after expenses; profit by product & category; best sellers (units/profit); slow movers
  (30/60/90 days, stock value tied up); payment mix; daily trend chart; top customers; outstanding
  credit/lay-by totals.
- Cash-up (expected cash = cash payments − cash refunds for the day).
- CSV export (sales, lines, stock, purchases, expenses) and monthly PDF report.
- **core tests:** every metric against a hand-checked fixture dataset (`core/test/fixtures/month.ts`)
  with the expected numbers written out in the test.

**Accept when:** every dashboard number equals the hand-checked fixture; the monthly PDF shares to
WhatsApp; voided sales are excluded and refunds reduce revenue and COGS.

### Phase 4 — Customers, credit, lay-bys — built 2026-12-13

Built as listed. Rules: ADR-016 (migration v3 adds `sales.closed_at`). CSV files: OQ13 approved.

- Customers list/detail with history and derived balance.
- Lay-by: deposit, part-payments, reserve/release stock, completion, cancel.
- Credit sale; "who owes what" list; share balance message on WhatsApp.
- **core tests:** lay-by and credit balances, overpayment guard, cancel with deposit refund.

**Accept when:** a lay-by reduces _available_ stock but not _on hand_; completing it turns it into a
sale with correct profit; the owed list matches the sum of open balances.

### Phase 5 — Supabase, sync, second device — built 2026-12-14

- Fresh Supabase project (Sammy's own), baseline migration (§3), RLS on all tables + CI guard.
- Sign-in, sync worker, "Back up now", sync status, failed-mutation screen.
- Photo upload to Storage.
- Conflict tests (§4), offline-day test, reinstall test.

**Accept when:** phone and tablet both sell the same product offline, sync, and both show the same
stock (including a negative-stock badge if oversold); reinstall + sign in restores every sale.

**Built (ADR-017):** `supabase/migrations/20261214000000_baseline.sql` (17 tables, RLS, conflict
triggers, `sync_push` / `sync_pull` / `sync_changed_tables`), schema guard test, HTTPS client with no
new dependency, Backup & sync screen (sign in, status, Back up now, refused changes), device migration
v4. Tested with two simulated devices (`apps/mobile/test/sync.test.ts`): same last unit sold offline on
both → both show −1; concurrent price edit; void vs stale refund; reinstall restores every sale and
report; 300-sale offline day. Photos deferred (OQ16). Setup: `docs/SUPABASE_SETUP.md`.

### Phase 6 — Polish & release

- Accessibility pass (contrast AA, 48px targets, screen-reader labels), low-end Android performance
  (cold start, 500-product list), empty/error states.
- EAS release build (APK), install guide + `USER_GUIDE.md` for Sammy, Vercel install page (if chosen).

**Accept when:** the v1 definition of done in the brief is met item by item.

---

## 7. Branding tokens (Phase 0)

Primary `#D6246E` · Primary soft `#F9D3E2` · Secondary `#5B2A86` · Ink `#141414` · Background `#FFFFFF`
· Surface `#FAF6F8` · Danger `#C62828` · Success `#2E7D5B`. Radius 12. Min tap target 48 (64 for Pay /
Complete). Contrast (computed by hand, to be enforced by a script in CI): white on `#D6246E` ≈ 6.5:1
and `#D6246E` on `#F9D3E2` ≈ 4.8:1, so both pass AA for normal text. Ink on Surface passes easily.

---

## 8. Decisions (answered 2026-12-13)

1. Vercel: static install page only → ADR-008.
2. Dependencies: `expo-local-authentication`, `react-native-svg` approved; Bluetooth printing removed → ADR-010.
3. Expo SDK: upgrade to current (58) → ADR-003.
4. Android package id: `com.sammyboutique.pos` (OPEN_QUESTIONS OQ10 asks to confirm spelling).
5. Acrylic Brush: $2.00 single, 2 for $3.00 (OQ3 answered 2026-12-13).
6. Offline oversell: allowed, negative stock + recount badge → ADR-007.
7. Seed catalogue allowed, flagged `needs_review` → ADR-006.
