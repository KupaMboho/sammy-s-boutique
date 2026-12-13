# EBC Gowns — Retail POS, Inventory & Hire Management System
## Master Project Brief & Claude Code Kickoff Prompt

> **How to use this file**
> 1. Fill in every `‹FILL IN›` marker in §2 and §14 with real answers from EBC Gowns. Anything you leave blank, Claude Code must add to `docs/OPEN_QUESTIONS.md` and *not* guess.
> 2. Create an empty repo, open it in VS Code, drop this file in as `docs/BRIEF.md` and drop the companion `CLAUDE.md` in the repo root.
> 3. In Claude Code, start with: *"Read `docs/BRIEF.md` and `CLAUDE.md` in full, then execute Phase 0 only."*
> 4. Attach **all** UI inspiration screenshots to that same first message — only the Zoho POS admin
>    screenshot has been supplied so far, which sets the admin shell but says nothing about the tablet
>    sell screen. Add at least one POS/checkout reference before Phase 2.
> 5. Do not let it skip Phase 0. The plan it produces is the thing you review, not the code.
>
> **The single highest-leverage hour on this project is the discovery call that fills in §2.** Twenty-two
> questions, one sitting with the owner, notes taken directly into this file. Every one you leave blank
> becomes either a wrong assumption baked into the schema or a rebuild in Phase 4.

---

## 1. Role & Operating Instructions

You are the **senior engineer and technical lead** on this project, working inside VS Code via Claude Code. You are not a code generator taking dictation — you are expected to interrogate requirements, name trade-offs, and refuse to guess at business rules.

**Non-negotiable working agreement:**

1. **Phase 0 first.** Before writing a single line of application code, produce: a clarifying-questions list, an architecture plan, a data model, a phase breakdown with acceptance criteria, and `docs/OPEN_QUESTIONS.md`. Wait for approval.
2. **Never invent business rules.** Deposit amounts, late-fee policy, VAT registration status, pricing tiers, return grace periods — if it isn't in this brief, it goes in `OPEN_QUESTIONS.md` and the code raises a clear "not configured" state. Do not ship a plausible-looking default silently.
3. **Strictly no seeded, demo, mock, sample or placeholder data.** Not in migrations, not in fixtures shipped to prod, not hardcoded in components, not as "example products" in the UI. Every list must have a properly designed empty state. Test fixtures live only in test files against an ephemeral test database.
4. **Small, reviewable increments.** Conventional commits. Each phase ends in a runnable, demoable slice — not a half-wired scaffold.
5. **Document decisions as you go** in `docs/DECISIONS.md` (lightweight ADR: context → options → decision → consequences).
6. **Justify every new dependency** in the commit message. Prefer the platform over a library.
7. **Flag disagreement.** If something in this brief is wrong, expensive, or over-engineered for a single-store business, say so before building it.

### 1.1 Delivery lead's notes — read before you plan

Five judgements have already been made on this project. Three are decisions; two are open questions you
are expected to answer in Phase 0. Do not quietly ignore any of them.

**1. Cash management is in scope, and it wasn't in the client's original mental model.**
Shift open/close with a declared float, mid-shift pickups and payouts, a **blind** cash count at close,
variance tracking and a printed Z-report. Without this, the system reports sales but gives the owner no
way to know whether the money in the drawer matches them — which is the actual reason small retailers buy
a POS. Treat it as core, not a nice-to-have. See §7.1.

**2. Deposits are a liability, not revenue — this is the schema's load-bearing decision.**
Model them separately from the moment the first table is written. If a deposit lands in the same bucket as
a sale, then takings, VAT, the P&L and every report downstream are wrong, and it is not a cheap fix later.
Deposits held, deposits refunded and deposits forfeited are three distinct reportable figures; only the
forfeited portion is income. See §6.

**3. "No barcodes" is a simplification, not a limitation — lean into it.**
Because gowns are handed out from a bin with no unique identifier, there is no serialised inventory, no
scan-to-issue, no per-item history and no item-condition lifecycle to model. That removes a substantial
amount of complexity. Do not reintroduce it out of habit because most POS reference architectures assume
scannable SKUs. See §3.2.

**4. Decided: no PowerSync. The sync layer is hand-rolled — and Supabase alone does not give you one.**
Be clear about what this means: the Supabase client is a network client with no local store, no write queue
and no replay. Removing PowerSync does not delegate offline to Supabase; it means we own the sync layer.
The architecture is local SQLite on the tablet as the read/write store, an outbox table of pending
mutations drained to Supabase on reconnect, and a pull loop against a stored watermark. This is tractable
here specifically because of the append-only event model in §5.2 — with no mutable rows to merge, sync
reduces to "push my writes, pull what's new," which is the tractable version of this problem rather than
the hard one. The trade accepted: a third-party subscription and its sync-rules learning curve, exchanged
for code we own, must test hard, and must maintain through every schema change. **Do not reintroduce
PowerSync, ElectricSQL, WatermelonDB or a similar sync framework without raising it as an ADR first.**
See §5.2 for the required behaviour and §12 for how it gets tested.

**5. Open risk: Bluetooth receipt printing is where projects like this die.**
Android Bluetooth Classic behaviour, ESC/POS command dialects, raster logo support and paper width are all
specific to the physical printer model. **Get one ugly, unstyled receipt printing from the real tablet to
the real printer inside Phase 1**, before anything is architected around it. If that spike fails, it
changes the hardware recommendation to the client — and that conversation is survivable in week one and
very expensive in week eight. See §8.

---

## 2. Business Context

**Client:** EBC Gowns (an arm of EBC Holdings), Benoni, East Rand, Gauteng, South Africa. Established 2013. Motto: *"Wear Your Success."*

**What they do:** Manufacture, sell and hire academic and ceremonial regalia — graduation gowns, choir gowns and court/legal gowns — supplying individual walk-in customers as well as institutions across South Africa and beyond. They currently operate **one physical store**.

**Delivered by:** Gladman Creative Designs (Pty) Ltd.

### 2.1 Facts you must confirm before building — `‹FILL IN›`

| # | Question | Answer |
|---|---|---|
| B1 | Full legal entity name, trading name, registration no., physical address, phone, email for receipts | EBC GOWNS, EBC GOWNS FLORIDA, "", 28 Goldman Street Florida Rodeport 1710, 0655008302, 0105008302, florida@ebcgowns.co.za |
| B2 | Are they VAT registered? If yes, VAT number and rate (currently 15%) | No |
| B3 | Full product catalogue: categories, items, variants (size / level / institution / colour) | Diploma Gowns, Degree Gowns, Belt/Sash/ |
| B4 | Which items are **hire only**, which are **sale only**, which are **both** | You can hire and sale everything, if otherwise, the system should allow admin to make changes.|
| B5 | Hire pricing model: flat fee per item? per-day? per-ceremony-period? | R250.00|
| B6 | Deposit policy: amount, refundable in full, what triggers forfeit | R250 flat per hire agreement (not per item — confirmed 2026-08-28, see ADR-011/OQ23), refundable in total, damaged gowns|
| B7 | Standard hire period and late-fee policy (per day? flat? grace period?) | Admin can edit in later|
| B8 | Damage / loss charges — fixed replacement values per item? | Yes |
| B9 | Payment methods accepted (cash / card machine brand / EFT / SnapScan / Zapper) | Cash, Card, card machine, EFT |
| B10 | Card machine: standalone terminal, or do they want integrated payments (Yoco/iKhokha/SumUp)? | Standalone|
| B11 | Do they take bookings/reservations ahead of ceremony dates, or is it walk-in only? | walk in only |
| B12 | Do they handle courier / delivery orders through the shop counter? | Yes |
| B13 | Bulk institution orders — invoiced on account, or paid at counter? | invoice on account |
| B14 | Custom manufacture orders — does the shop take deposits and track production status? | Yes |
| B15 | Are returned gowns immediately re-hireable, or do they go through cleaning first? | immediately re-hireable |
| B16 | Number of staff, and their roles (owner / manager / cashier) | 2, manager, cahsier |
| B17 | Trading hours, and peak graduation seasons (for capacity planning) | 07:00 - 17:30 |
| B18 | Exact tablet model(s) and Android version | Android 8+ |
| B19 | Exact Bluetooth printer make/model and paper width (58mm or 80mm) | Don't have one yet|
| B20 | Internet at the shop: fibre / LTE / mobile hotspot? How reliable? | Wifi router |
| B21 | What are they using today (paper book? spreadsheet? another POS?) and is there data to migrate? | paper book |
| B22 | Brand assets: logo files, brand colours, fonts | logo: /media/ebc_gown_logo |

---

## 3. Scope

### 3.1 In scope

| Module | Summary |
|---|---|
| **POS (tablet)** | Fast counter checkout for sales and hires, offline-capable, receipt printing |
| **Inventory** | Quantity-based stock per product variant, movement ledger, receiving, adjustments, stocktake |
| **Hire / Return management** | Issue on hire, deposits, due dates, returns, late & damage fees, overdue tracking |
| **Order management** | Counter-taken orders: custom manufacture, courier/delivery, institution bulk, with fulfilment status |
| **Reporting** | Sales, tender mix, VAT, deposit liability, stock on hand & on hire, staff performance, hire utilisation |
| **Admin portal (web)** | Everything above plus catalogue, pricing, users, roles, settings, audit log, exports |
| **Cash management** | Shift open/close with float, cash pickups & payouts, cash-up variance, X/Z reports |

### 3.2 Explicitly out of scope (v1)

- **CRM/marketing** — no campaigns, segments, loyalty automation or messaging engine. Customers exist only as records attached to hires and orders (needed for accountability on a rental), plus a manual overdue call-list export.
- **Unique item tracking** — gowns have no barcodes or serial numbers. Stock is tracked **by quantity per variant only**. A customer buys or hires "1 × Bachelor Gown, Size L" and any physical gown from that bin is handed over. Do not design serialised inventory, per-item RFID, or scan-to-issue flows.
- Manufacturing / production floor management (beyond an order status field).
- E-commerce storefront and online payments.
- Accounting system (export to CSV; possible Xero/Sage integration is a later phase).
- Multi-branch operations — **but see §5.4: the schema must be multi-store-ready from day one.**
- Payroll, HR, supplier procurement workflow.

---

## 4. Users & Environments

| User | Environment | Primary need |
|---|---|---|
| **Cashier** | Android tablet, landscape, shop floor, possibly a queue of graduates behind the counter | Ring up a sale or hire in under 45 seconds without thinking. Never lose a sale because the internet dropped. |
| **Manager / Shop supervisor** | Tablet + web | Cash-up, overdue hires, stock adjustments, refunds, voids, daily numbers |
| **Owner / Admin** | Web (desktop-first, usable on a phone — ADR-014) | Catalogue & pricing, staff, reports, audit trail, business oversight |

**Design bias:** the cashier is the primary user and the least tolerant of friction. When cashier speed conflicts with admin elegance, the cashier wins.

---

## 5. Technical Architecture

### 5.1 Confirmed stack

```
apps/
  admin/      React 19 + Vite + TypeScript + Tailwind + shadcn/ui
              TanStack Query · TanStack Router · react-hook-form + zod · Recharts
  pos/        React Native via Expo (dev build, NOT Expo Go) + expo-router
              NativeWind · expo-sqlite (local store) · custom sync engine · Android tablet target
packages/
  core/       Pure TypeScript domain logic — pricing, VAT, deposits, late fees,
              stock projections, receipt formatting. Zero framework imports. Heavily unit tested.
  sync/       The offline engine: outbox queue, push/pull loop, watermark tracking, retry &
              backoff, conflict reporting. Pure TS against injected adapters so it is unit
              testable without a device. See §5.2.
  db/         Generated Supabase types, zod schemas, shared query helpers
  ui/         Design tokens (colour, type, spacing) shared across web + native
supabase/
  migrations/ Declarative SQL migrations. RLS policies. Postgres functions. NO seed data.
  functions/  Edge functions (receipt numbering, reporting aggregates, exports)
docs/
  BRIEF.md · DECISIONS.md · OPEN_QUESTIONS.md · RUNBOOK.md · TESTING.md
```

Tooling: **pnpm workspaces + Turborepo**, TypeScript strict mode, ESLint + Prettier, Vitest (core + web unit), Playwright (admin E2E), Maestro (POS smoke flows), GitHub Actions CI, EAS Build for the Android APK/AAB, Sentry for error reporting.

### 5.2 Offline-first — the hard part, get this right

The shop is single-location with unreliable-to-unknown connectivity, and graduation season means queues. **Selling must never depend on the network.**

- **PowerSync** sits between Supabase Postgres and a local SQLite database on each tablet. The tablet reads and writes SQLite; PowerSync streams changes both ways.
- **Alternative to evaluate in Phase 0 (see §1.1.4):** a hand-rolled outbox — local SQLite as the read/write
  store, a `pending_mutations` table drained to Supabase on reconnect with retry and backoff, and a pull of
  changed rows since a stored watermark. The append-only event model below is what makes this viable: with
  no mutable rows to merge, sync is mostly "replay my writes, fetch what's new." Weigh: PowerSync's
  subscription cost and sync-rules complexity against owning and maintaining the queue, the retry semantics
  and the schema-migration path yourself. Recommend one, record it as ADR-001.
- Use an **Expo dev build** (`expo prebuild`), not Expo Go — PowerSync and the Bluetooth printer both require native modules.
- **All primary keys are client-generatable UUIDs (v7 preferred for index locality).** Never rely on a database sequence for an ID a tablet needs immediately.

**Sync rules — do not sync the whole database to a tablet:**
- Full: active catalogue, price lists, current stock levels, store settings, staff.
- Scoped: open hire agreements, open orders, customers referenced by an open hire, the current shift, and transactions from the last N days for this device (N configurable, default 30).
- Never: historical reporting data, audit log, archived records.

**Conflict strategy — this is the key architectural decision:**

> **Stock levels are derived, never directly mutated.**
>
> A tablet that writes `qty_on_hand = 12` will silently destroy another device's concurrent decrement. Instead, every stock change is an **append-only row in `stock_movements`** (`+5 received`, `-1 sold`, `-1 hire_out`, `+1 hire_return`, `-1 write_off`). Movements are immutable facts that merge without conflict. Current stock is computed server-side (materialised view or incrementally-maintained `stock_levels` table updated by trigger) and projected optimistically on-device by replaying local unsynced movements over the last known synced level.

Apply the same principle everywhere: **sales, payments, returns and cash movements are immutable append-only events.** Corrections are new compensating events (a void or refund row), never an UPDATE or DELETE. This gives you a clean audit trail for free and makes offline merge trivial.

**Consequences you must handle explicitly:**
- Offline oversell is possible (two devices sell the last gown). Accept it. Detect it server-side, surface it on an **Exceptions** report for the manager, and show a soft "low stock — verify on shelf" hint at the counter rather than a hard block.
- **Receipt numbering.** Sequential numbering cannot be generated offline. Use `EBC-{DEVICE_CODE}-{YYMMDD}-{local_seq}` as the immediately-printed reference, and have the server assign the authoritative sequential tax-invoice number on sync. Print the device reference; show both in admin. Confirm with the client's accountant that this satisfies their invoicing requirements.
- **Clock skew.** Record both `occurred_at` (device clock) and `recorded_at` (server `now()`). Reports use server time; receipts show device time. Warn the cashier if device clock drift exceeds ~5 minutes on sync.
- Show a persistent, unmissable **sync status indicator**: synced / syncing / offline + count of pending writes. A cashier must always be able to answer "did that sale save?"

### 5.3 Security

- Supabase Auth. **Row Level Security on every table, no exceptions** — including via PowerSync's connector. Write a test that fails if any table has RLS disabled.
- **Shared-tablet auth pattern:** the device authenticates once with a long-lived store/device account. Individual cashiers then unlock with a **4–6 digit PIN** (Argon2/bcrypt hash, synced to the device, verified locally so it works offline). Every transaction is stamped with `staff_id`. Auto-lock after configurable idle time.
- Manager PIN required for: voids, refunds, price overrides, discounts above a threshold, stock adjustments, deposit forfeits, shift close with variance over a threshold. Every override writes an `audit_log` row with actor, reason and before/after.
- Server-side validation of all money maths in Postgres functions — never trust a client-computed total.
- **POPIA compliance:** collect the minimum PII needed (name, phone, and — only if the deposit policy requires it — an ID reference). Document lawful basis and retention period. Encrypt at rest (Supabase default), and never log PII to Sentry.

### 5.4 Standing constraints

- **Money is stored and computed as integer cents.** No floating-point arithmetic on currency, anywhere. Format for display only at the edge.
- Currency ZAR (`R`), locale `en-ZA`, timezone `Africa/Johannesburg`. Store all timestamps as `timestamptz` in UTC.
- **Multi-store ready:** every transactional table carries `store_id` and RLS scopes on it from day one, even though only one store exists. Adding branch two must be a data change, not a migration of the entire schema.
- Tax is configurable per product (standard-rated / zero-rated / exempt) and the whole VAT layer must be switchable off if EBC is not VAT registered.
- Accessibility: minimum 4.5:1 contrast, 48dp minimum tap targets, no interaction that depends on hover, full functionality at 200% text scale on the admin portal.

---

## 6. Data Model (starting point — refine in Phase 0)

Core entities. Propose improvements; do not treat this as final.

**Catalogue**
- `products` — name, category, description, `is_sellable`, `is_hireable`, tax class, active
- `product_variants` — the actual stock-keeping unit: product + attributes (size, academic level, institution, colour, fabric), SKU, sale price, hire price, deposit amount, replacement value, reorder point
- `categories`, `price_lists`, `price_list_items` (for institution / bulk pricing tiers)

**Inventory**
- `stock_movements` *(append-only)* — variant, store, qty delta, reason enum (`received`, `sold`, `hire_out`, `hire_return`, `cleaning_in`, `cleaning_out`, `adjustment`, `write_off`, `stocktake`), reference to source document, staff, occurred_at, recorded_at, note
- `stock_levels` — derived: `qty_available`, `qty_on_hire`, `qty_in_cleaning`, `qty_reserved`
- `stocktakes` / `stocktake_lines` — counted vs expected, variance, approval

**Sales**
- `transactions` *(append-only)* — type (`sale`, `hire`, `mixed`, `return`, `refund`, `void`), store, device, shift, staff, customer (nullable for anonymous walk-ins), status, subtotal/discount/tax/total in cents, device reference, server invoice number
- `transaction_lines` — variant, qty, unit price, discount, tax, line type (`sale` / `hire` / `deposit` / `fee`)
- `payments` — transaction, method (`cash`, `card`, `eft`, `snapscan`, `zapper`, `deposit_applied`), amount, external reference, tendered/change for cash. Multiple rows = split payment.

**Hire**
- `hire_agreements` — transaction, customer, hire_start, due_date, ceremony_date, institution, status (`active`, `partially_returned`, `returned`, `overdue`, `written_off`), total deposit held
- `hire_lines` — variant, `qty_out`, `qty_returned`, `qty_lost`, `qty_damaged`, per-unit deposit, due_date
- `hire_returns` — return event: agreement, staff, occurred_at, condition notes, late fee charged, damage fee charged, deposit refunded, deposit forfeited

> **Deposits are a liability, not revenue.** Model them separately so the P&L and the "deposits currently held" figure are both correct. This is the single most common thing rental POS systems get wrong.

**Orders** (custom manufacture / courier / institution bulk)
- `orders`, `order_lines` — status pipeline (`quoted` → `confirmed` → `in_production` → `ready` → `collected`/`dispatched` → `completed` / `cancelled`), deposit paid, balance due, promised date, delivery details

**Operations**
- `stores`, `devices`, `staff`, `roles`, `shifts` (float, expected vs counted cash, variance, X/Z reports), `cash_movements` (pickups, payouts, petty cash), `customers` (minimal: name, phone, email, optional ID reference, institution), `settings`, `audit_log`

---

## 7. Feature Specifications

### 7.1 POS — Tablet (the priority)

**Sale flow**
1. Cashier unlocks with PIN → lands directly on the sell screen. No dashboard in the way.
2. Product grid with large touch tiles, grouped by category tabs, plus instant type-ahead search (fuzzy, matches SKU and name). Recently-sold and pinned favourites first — graduation season is one or two products 80% of the time.
3. Tap a product → if it has variants, a fast variant picker (size/level grid, not a dropdown). Tap again to increment quantity.
4. Each line is marked **Sale** or **Hire** — a hireable product prompts for which, or defaults per product config.
5. Cart panel: line items, qty steppers, remove, line discount (permissioned), running subtotal / VAT / total, and a separate **Deposits** subtotal for hire lines.
6. **Checkout** → tender screen: quick-cash buttons (exact, R50, R100, R200, next round-up), split payment support, change due displayed very large.
7. If any hire lines: capture customer (name + phone minimum, quick-search existing by phone), confirm due date (defaults from policy), show deposit total, capture agreement acceptance.
8. Complete → print receipt (and hire agreement slip if applicable) → return to a clean sell screen. Total flow target: **under 45 seconds** for a typical hire.

**Also required**
- Park / resume sale (customer went to fetch their card)
- Void a line, void a whole sale (manager PIN), refund against a prior receipt
- Reprint last receipt; reprint by receipt lookup
- Customer quick-add inline — never make the cashier leave checkout to create a customer
- No-sale (drawer open) event logged
- Offline banner + pending-writes count
- Low-stock soft warning at the point of adding to cart

**Returns flow (hire)**
1. **Returns** tab → search by phone number, receipt reference, or customer name. Phone number is the primary path — that's what a graduate remembers.
2. Show open hire lines with due dates and days overdue.
3. Select what's coming back, with quantity (partial returns are normal — cap returned, gown not yet).
4. Condition assessment per returned item: OK / damaged / lost.
5. System computes late fee + damage/loss charges from policy → net deposit refund or amount still owing.
6. Take payment if owing, or refund deposit (record tender used).
7. Print return slip showing deposit settled. Stock movement: `hire_return` (into cleaning bucket if §B15 says so, otherwise straight to available).

**Shift management** *(core, not optional — see §1.1.1)*
- Open shift: cashier + declared float
- Mid-shift: cash pickup, payout with reason
- Close shift: blind count (count first, *then* reveal expected — prevents fudging), variance, manager approval if over threshold, Z-report printed

### 7.2 Admin portal — Web

- **Dashboard** — today's takings, tender mix, transaction count, active hires, overdue hires, deposits held, low stock, exceptions
- **Catalogue** — products, variants, bulk CSV import/export, pricing, deposits, tax class, images
- **Inventory** — current levels, receive stock, adjustments with reasons, stocktake workflow, movement history per variant (full audit trail)
- **Hires** — all agreements, filter by status/date/institution, overdue list with printable/exportable call sheet, manual close-out and write-off
- **Orders** — pipeline board or table with status transitions, deposits and balances, promised dates
- **Customers** — searchable list, hire history, outstanding items. Minimal, per scope.
- **Reports** — sales by day/week/month, by product, by category, by staff, by tender; VAT report; deposit liability report; hire utilisation (how often each variant is out); stock valuation; exceptions (oversells, variances, voids, overrides). All exportable to CSV and PDF.
- **Staff & roles** — users, PINs, permissions matrix
- **Settings** — store details, tax config, hire policy (period, late fees, deposits), receipt template & footer text, devices, printers
- **Audit log** — filterable, immutable, exportable

---

## 8. Hardware Integration

- **Tablets:** Android, landscape orientation locked on the sell screen. Target the specific model in §B18 — verify screen size and Android API level before choosing libraries.
- **Bluetooth thermal printer:** ESC/POS over Bluetooth Classic (SPP). Confirm model and paper width first (§B19), then choose the library — evaluate `react-native-esc-pos-printer` and `@point-of-sale/receipt-printer-encoder`. **Build a printer spike in Phase 1 against the real device.** The Phase 1 goal is deliberately low: one
ugly, unstyled receipt — plain text, no logo, no layout work — printed from the actual tablet to the actual
printer. Nothing else in the print stack gets built until that works. Receipt printing is the single most
common source of "works on my machine" failure in POS projects, and if the chosen hardware turns out to be
unsupported, that is a week-one conversation with the client, not a week-eight crisis.
- Print queue must be **resilient**: printing is not part of the transaction. The sale commits to SQLite first, then queues the print job. A failed print offers retry and never blocks or reverses the sale.
- Receipt layout: logo (if the printer supports raster), business details, VAT number, invoice reference, date/time, cashier, line items, subtotal/VAT/total, tender & change, hire section with due date and deposit, return terms footer, thank-you line.
- **Payments:** assume a **standalone card terminal** for v1 — the cashier taps the amount into the machine and the POS records method + reference. Integrated payments (Yoco/iKhokha SDK) is a Phase 6+ candidate only if §B10 says so; note that integrated terminals generally require connectivity, which conflicts with the offline-first requirement.
- Cash drawer: only if one exists and is kick-connected to the printer.

---

## 9. Design Direction

**Reference material supplied:** one Zoho POS admin screenshot. That covers the **admin shell only** — there
is currently no visual reference for the tablet sell screen, and you should not extrapolate one from a
desktop admin layout. If a POS/checkout reference hasn't been provided by Phase 3, ask for one or propose
two or three directions for approval before building the sell screen.

**Admin reference:** the attached Zoho POS screenshot establishes the admin shell — dark navy icon rail plus a secondary dark nav column, clean near-white content area, indigo primary actions, generous whitespace, clear typographic hierarchy, and a progress-driven onboarding checklist. Match that structural clarity; do not clone it. This must look like EBC Gowns, not like Zoho.

**Brand:** derive the palette from EBC Gowns' own assets (§B22). Academic regalia is formal and celebratory — the visual language should read considered and premium, not generic SaaS-blue. Ceremonial deep tones with a confident accent will serve the brand better than default indigo.

**Admin portal**
- Persistent left navigation, breadcrumbed content area, a consistent page template (title / actions / filters / content)
- Data-dense tables with sticky headers, column sorting, saved filters, inline row actions
- Typography: one strong sans (Inter, Plus Jakarta Sans, or the brand font) with a genuine type scale, not five arbitrary sizes
- 8px spacing system, consistent radii and elevation, tokenised colours — no hex codes scattered through components
- Every list gets a designed empty state that explains what to do next (critical, given the no-seed-data rule)
- Loading skeletons, not spinners. Optimistic updates where safe.

**Tablet POS**
- Landscape-first: category rail | product grid | cart panel
- **Minimum 56×56dp tap targets on the sell screen; 64dp for primary actions.** Fingers, not styluses, sometimes in a hurry.
- High contrast — a shop can be brightly lit and tablets get glare. Test at low brightness.
- Very large numerals for totals and change due. A cashier reads change from arm's length.
- Colour must never be the only signal (overdue, low stock, offline all need an icon or label too)
- Undo over confirm: prefer a 5-second undo toast to a modal on every action. Reserve modals for genuinely destructive, un-undoable things.
- Immediate haptic + visual feedback on every tap. Perceived speed matters more than actual speed.
- Design the **offline state as a first-class state**, not an error banner bolted on.

---

## 10. Delivery Phases

Each phase must end runnable and demoable.

| Phase | Deliverable | Done when |
|---|---|---|
| **0 — Discovery** | Clarifying questions, architecture plan, ERD, phase plan, `CLAUDE.md`, `OPEN_QUESTIONS.md`, ADR-001 | Kupa approves the plan |
| **1 — Foundations** | Monorepo, Supabase schema + RLS + migrations, auth, generated types, design tokens, CI, **printer spike on real hardware** | `pnpm dev` runs both apps; RLS test suite green; a receipt prints from the tablet |
| **2 — Catalogue & Inventory** | Admin: products, variants, pricing, stock receiving, adjustments, movement ledger, CSV import | Real EBC catalogue can be entered and stock levels are correct |
| **3 — POS core** | Offline sync, sell screen, cart, tender, split payments, receipt print, park/void/refund, shift open/close | A cashier can complete a cash sale with the network switched off, and it syncs on reconnect |
| **4 — Hire & Returns** | Hire lines, customer capture, deposits, agreements, returns, late/damage fees, overdue tracking | Full hire → return → deposit settlement cycle works offline |
| **5 — Reporting** | All reports in §7.2, CSV/PDF export, dashboard | Numbers reconcile against manually calculated test transactions |
| **6 — Orders** | Custom/courier/bulk orders with status pipeline, deposits, balances | Counter can take and track an order to collection |
| **7 — Hardening & Launch** | Perf pass, error handling, offline chaos testing, Sentry, backups, APK distribution, UAT, training material, runbook | UAT signed off; staff trained; rollback plan documented |

---

## 11. Definition of Done (every phase)

- TypeScript strict, zero `any` without a written justification comment
- Core domain logic (pricing, VAT, deposits, late fees, stock projection) has unit tests including edge cases: zero-value lines, 100% discount, partial returns, over-returns, refunds against partially-returned hires, and rounding at the cent boundary
- RLS policies exist and are tested for every new table
- No console errors or warnings
- Offline behaviour explicitly tested for anything the tablet touches
- Empty, loading and error states designed and implemented
- `docs/DECISIONS.md` updated
- No seeded data anywhere in the shipped artefact

---

## 12. Testing Strategy

- **Unit (Vitest):** `packages/core` — all money maths, fee calculation, stock projection. This is where correctness lives.
- **Integration:** Postgres functions and RLS policies against a local Supabase instance.
- **E2E (Playwright):** admin critical paths — create product, receive stock, view report.
- **Device (Maestro):** POS smoke flows — complete a sale, complete a hire, process a return.
- **Offline chaos testing (manual checklist, Phase 7):** airplane mode mid-sale; force-close the app between commit and print; two tablets selling the same last item; sync after 24h offline; low battery during checkout; printer out of paper; clock set wrong.
- **UAT:** real cashiers, real stock, a scripted busy-counter scenario before go-live.

---

## 13. Risks to Manage Actively

| Risk | Mitigation |
|---|---|
| Bluetooth printing fails on the actual hardware | Spike in Phase 1 on the real device, before building around it |
| Offline sync conflicts corrupt stock | Append-only movement ledger; derived levels; exceptions report |
| Deposits misreported as revenue | Model deposits as a liability from the schema up; test the reports |
| Graduation-season load overwhelms the counter | Optimise the sell path relentlessly; measure taps-to-complete |
| Scope creep into CRM / e-commerce | This brief is the contract; changes go through `OPEN_QUESTIONS.md` |
| Client can't populate the catalogue | Build CSV import in Phase 2; offer a data-entry session |
| Cashier resistance to a new system | Involve them in UAT; keep the sell screen simpler than the paper book |

---

## 14. Project Configuration — `‹FILL IN›`

- Repo name / GitHub org: ‹FILL IN›
- Supabase project region: ‹recommend eu-west-1 or the closest available to ZA — confirm latency›
- PowerSync: Cloud or self-hosted? ‹FILL IN›
- Target go-live date and any graduation-season deadline: ‹FILL IN›
- Budget ceiling for monthly infrastructure (Supabase + PowerSync + Sentry + EAS): ‹FILL IN›
- APK distribution: direct sideload, Google Play internal testing, or MDM? ‹FILL IN›
- Who signs off UAT at EBC Gowns? ‹FILL IN›

---

## 15. Your First Task — Phase 0 Only

Do not write application code yet. Produce:

1. **Clarifying questions** — everything you need that this brief doesn't answer, grouped by domain vs technical, ordered by how much each one blocks progress. Be specific; "what are the business rules?" is not a question.
2. **Architecture plan** — confirm or challenge the stack. Answer the two open questions in §1.1 explicitly:
   (a) PowerSync vs. a hand-rolled outbox queue for a single-store deployment, with the monthly cost
   implication and a plain verdict on whether PowerSync is disproportionate at this scale; and (b) the
   Phase 1 printer spike — which library you'd try first against the hardware in §B18/§B19, and what your
   fallback is if it fails.
3. **Data model** — an ERD (Mermaid) and table definitions, with your critique of §6.
4. **Phase plan** — refine §10 with realistic estimates and explicit acceptance criteria per phase.
5. **Files:** `CLAUDE.md`, `docs/DECISIONS.md` (with ADR-001 on the offline sync strategy), `docs/OPEN_QUESTIONS.md`, and a proposed repo tree.
6. **Your three biggest concerns** with this project as specified.

Then stop and wait for approval.