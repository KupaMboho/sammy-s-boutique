# Architectural Decisions — EBC Gowns POS

Lightweight ADR log: context → options → decision → consequences. Add new entries below; never edit a
past decision's substance in place — supersede it with a new ADR that references the old one, same
append-only discipline as the rest of this system.

---

## ADR-001: Offline sync — hand-rolled outbox, not PowerSync

**Status:** Decided (already settled in `docs/BRIEF.md` §1.1.4; recorded here for traceability).

**Context**

Single store, a small number of Android tablets at one counter, unreliable-to-unknown connectivity, and
a hard requirement that selling never depends on the network (§5.2). Two architectures were on the table:

- **A — PowerSync.** Managed bidirectional sync between Postgres and local SQLite, a "sync rules" DSL for
  scoping what each device pulls, mature conflict-resolution machinery, native SDKs for the mobile side.
  Paid subscription beyond a limited free tier, priced by device/data volume — confirm current pricing at
  powersync.com before budgeting, but even the entry paid tier is an ongoing line item.
- **B — Hand-rolled outbox.** Local SQLite as the tablet's read/write store, a `pending_mutations` table
  drained to Supabase on reconnect with retry/backoff, and a pull loop against a stored watermark. No
  subscription; the engineering cost is building and testing `packages/sync` and maintaining it through
  schema changes.

The deciding factor is what the data model looks like, not device count: §5.2 makes **every write in this
system an append-only event** — stock movements, transactions, payments, cash movements. Nothing is ever
mutated in place. That is precisely the condition under which sync degrades from "merge conflicting
writes to the same row" (the hard, general problem PowerSync's conflict machinery exists to solve) to
"push my new rows, pull rows newer than my watermark" (a much smaller, well-understood problem).

**Decision**

Hand-rolled outbox + watermark pull, built in `packages/sync` as pure TypeScript against injected
adapters (unit-testable without a device).

**Rationale**

For a single store with a handful of devices and an append-only schema, PowerSync is a general-purpose
conflict-resolution engine bought to solve a conflict-resolution problem this schema doesn't have. Paying
an ongoing subscription plus absorbing a sync-rules DSL learning curve is disproportionate at this scale.
The trade accepted is explicit: GCD owns the queue drain, retry semantics, and watermark logic, and must
test it directly rather than trusting a vendor's test suite — but that's bounded, specifiable work, not
open-ended distributed-systems research, because the append-only model removes the merge problem before
sync code ever runs.

**Consequences**

- `packages/sync` is built and integration-tested in Phase 1 (skeleton) and Phase 3 (full sell-flow
  sync), including the offline chaos scenarios in §12: two tablets selling the last unit of the same
  variant, 24h-offline reconnect, force-close between commit and print.
- Stock levels, transaction totals, and every other derived figure are computed server-side from the
  event stream and projected optimistically on-device by replaying local unsynced events — never written
  directly as a mutable quantity from a client (§5.2, `CLAUDE.md` rule 4).
- Offline oversell is accepted, not prevented, and surfaced on an Exceptions report rather than hard-blocked
  at the counter (§5.2).
- **Do not reintroduce PowerSync, ElectricSQL, WatermelonDB, or a similar sync framework without a new
  ADR that supersedes this one.** If device count or write concurrency grows enough that the "no mutable
  rows to merge" assumption stops holding — e.g. a future multi-store rollout with real-time cross-store
  stock visibility — that's the trigger to revisit, not a default preference for a bigger framework.

---

## ADR-002: Bluetooth receipt printer — library choice and spike plan

**Status:** Decided (approach), blocked on hardware (see `OPEN_QUESTIONS.md` OQ4).

**Context**

§1.1.5 and §13 both flag Bluetooth thermal printing as the risk most likely to sink a project like this —
Android Bluetooth Classic behaviour, ESC/POS command dialects, raster logo support, and paper width are
all specific to the physical printer model, and none of that is known yet: no printer has been purchased
(B19: "Don't have one yet"). Phase 1's exit criterion is deliberately narrow — one ugly, unstyled,
plain-text receipt printed from the real tablet to the real printer — precisely so this risk surfaces in
week one, not week eight.

**Decision**

1. **Buy hardware before or at the very start of Phase 1.** Recommend an ESC/POS-compatible thermal
   printer with Bluetooth Classic (SPP) support — SPP is the most broadly compatible transport across
   both candidate libraries below. Paper width is a business call, not an engineering one: 80mm gives more
   room for the hire agreement terms text on the receipt; 58mm is cheaper and adequate for a plain sale
   receipt. This is now tracked as OQ4 — not choosing a specific brand/model here, since it's the client's
   purchase to make.
2. **Library to try first: `react-native-esc-pos-printer`.** It's a purpose-built RN wrapper that handles
   both Bluetooth pairing/transport and ESC/POS command generation in one package, which minimizes the
   integration surface for a Phase 1 spike that only needs to prove "bytes reach the printer and paper
   comes out."
3. **Fallback: `@point-of-sale/receipt-printer-encoder` + a raw Bluetooth Classic SPP module** (e.g.
   `react-native-bluetooth-classic`) if the first library's Expo dev-build native-module story or device
   compatibility doesn't pan out on the real hardware. This decouples "what bytes to send" (the encoder)
   from "how to send them" (the transport), which is a smaller, more debuggable surface when the
   higher-level library breaks on a specific tablet+printer combination.
4. **If both fail against the purchased hardware inside the Phase 1 timebox, escalate immediately** as a
   hardware-swap conversation with the client rather than continuing to sink time into driver-level
   workarounds — per §1.1.5, that conversation is survivable in week one and expensive in week eight.

**Consequences**

- Phase 1 cannot fully close until a printer is in hand; this is called out explicitly in the phase plan
  below rather than left as a silent dependency.
- Printing remains architecturally decoupled from the sale regardless of which library wins: the sale
  commits to SQLite first, the print job is queued second, and a failed print offers retry without
  blocking or reversing the sale (`CLAUDE.md` rule 10).

---

## ADR-003: Reservations and the collection calendar are in scope

**Status:** Decided 2026-08-26 (OQ20).

**Context.** `BRIEF.md` B11 says "walk-in only" and §3.2 puts bookings out of scope. The client's answer
contradicts both: walk-in customers reserve a gown for a later collection date, and the shop's own banner
carries the call-to-action "RESERVE YOUR GOWN". The brief was wrong, not the client.

This collides with OQ16, where confirmed bulk orders were told to *accept* oversell rather than reserve
stock. Both cannot use the same rule: a reservation whose whole purpose is guaranteeing a specific gown on
a specific date is worthless if it doesn't hold stock.

**Decision.** Reservations hold stock; orders do not.

- `reservations` / `reservation_lines`, holding `qty_reserved` against a variant for a collection date.
- `stock_levels.qty_reserved` is **reinstated** (it was proposed for removal in the Phase 0 critique).
  `qty_available` becomes `qty_on_hand - qty_on_hire - qty_reserved`.
- A reservation is a **soft hold**, consistent with §5.2's stance on oversell: it decrements availability
  and warns at the counter, but never hard-blocks a walk-in sale. A cashier facing a real customer with
  cash must always be able to complete the sale; the resulting conflict surfaces on the Exceptions report.
- Reservations expire. An uncollected reservation past its collection date releases its hold via a
  `reservation_release` stock movement, so abandoned reservations can't silently strangle availability.
- Bulk/custom orders keep the OQ16 answer: no hold, accept oversell, surface on Exceptions.

**Consequences.** Adds a table pair, a movement reason pair, an expiry job, and a calendar view in admin.
Lands in **Phase 4** alongside hire (they share the customer-capture and deposit machinery), not Phase 3 —
putting it in Phase 3 would delay the sell path, which is the hot path. §3.2 of the brief is now stale on
this point.

---

## ADR-004: Role enum, not a permissions matrix

**Status:** Decided 2026-08-26.

**Context.** §6 lists a `roles` table and §7.2 an admin "permissions matrix". OQ6 confirms the real
deployment: **one device, two users** (a manager and a cashier), plus the owner on web.

**Decision.** A `staff.role` enum (`owner`, `manager`, `cashier`) with the capability map as a pure
function in `packages/core`. No `roles` table, no `permissions` table, no join.

**Rationale.** A permissions matrix is infrastructure for an org that changes who can do what. Two staff
members don't need one, and a runtime-editable matrix is a security surface that has to be tested for
every path it gates. A typed capability map is unit-testable, reviewable in a diff, and cannot be
misconfigured at 4pm on a Friday.

**Consequences.** Adding a fourth role is a code change, not a settings change. Accepted — at this size
that's a feature. Revisit if headcount grows past ~6 or a second branch lands (see ADR-001's trigger).

---

## ADR-005: Single-device deployment — what it changes, and what it doesn't

**Status:** Noted 2026-08-26 (OQ6).

**Context.** One tablet in one shop. Two staff sharing it via PIN.

**What it changes.** Concurrent-write conflict between devices is currently impossible. The "two tablets
sell the last gown" scenario in §5.2 is theoretical, so the Exceptions report is built but not optimised,
and no engineering effort goes into merge heuristics.

**What it does not change.** Sync is still required in full — the tablet still goes offline, still queues
writes, still reconciles with the cloud, and the admin portal still writes concurrently from the web. The
append-only model stays. This decision **strengthens** ADR-001: a managed sync framework would be even
more disproportionate for one device than it was for several.

**Consequence.** Do not let "there's only one device" become a reason to skip the outbox, skip the
watermark, or write directly to Supabase from the tablet. Offline is a first-class state regardless of
device count.

---

## ADR-006: POS targets any Android 8+ screen, not a fixed landscape tablet

**Status:** Decided 2026-08-26 (OQ5).

**Context.** §9 specifies "landscape-first, locked orientation" for the sell screen. OQ5 clarifies there
is no specific tablet — the app must install on any Android 8+ device, down to phone-sized screens.

**Decision.** `minSdkVersion 26`. The sell screen is responsive with two layouts, not one:

- **≥600dp width (tablet):** the three-column layout from §9 — category rail │ product grid │ cart panel.
- **<600dp (phone):** grid full-width, cart collapses to a persistent bottom bar (item count + total)
  that expands to a sheet. The tender flow becomes a full screen rather than a panel.

Orientation is **not** locked, since locking landscape makes a phone unusable.

**Consequences.** Roughly one extra layout to build and test per POS screen. Tap-target minimums (56dp,
64dp primary) are unchanged and are the binding constraint on the phone layout. Maestro smoke flows run
at both widths.

---

## ADR-007: Money policy is effective-dated, never a mutable settings row

**Status:** Decided 2026-08-26 (OQ11, OQ15).

**Context.** The late fee is R100/item/day (OQ11) and the custom-order deposit is a % of quote (OQ15) —
and the client was explicit that both must be admin-editable, because prices will rise.

**Decision.** Policy lives in `hire_policies` with an `effective_from` timestamp and no `UPDATE` path.
Editing a fee inserts a new row. Fee calculation resolves the policy that was in effect at the hire's
`occurred_at`, not the policy in effect today.

**Rationale.** A single mutable settings row means raising the late fee retroactively rewrites what every
past overdue hire owed, and silently changes historical reports. That's the same class of bug as mutating
a stock quantity, and the same fix applies: append, don't update.

**Consequences.** The first policy row is created by the manager in Settings on first run — **not** by a
migration, per Hard Rule 1. Until it exists, hire checkout is blocked with an explicit "hire policy not
configured" state rather than falling back to a guess.

---

## ADR-008: POPIA — ID numbers stored, ID documents never

**Status:** Decided 2026-08-26 (OQ18).

**Context.** The shop collects an ID number and a photocopy of the ID when someone hires, and keeps the
copies in a physical safe.

**Decision.** `customers.id_number` is stored as text. The system **never** stores, uploads, captures or
attaches an image of an identity document. The physical safe remains the system of record for copies.

**Rationale.** The ID number supports the legitimate purpose — accountability for an unreturned gown
against a deposit. An ID document image adds materially more sensitive PII, a breach surface, and a
retention obligation, for no additional operational benefit the number doesn't already provide.

**Consequences.**
- Lawful basis: legitimate interest in recovering hired goods and settling deposits.
- Retention: ID number is cleared once the hire is closed and the deposit settled, plus a retention window
  to be confirmed with the client (proposed: 12 months). Add to the Phase 7 runbook as a scheduled job.
- `id_number` is never sent to Sentry, never written to `audit_log` in plaintext, and is masked in admin
  list views (last 4 digits) with full reveal permissioned and audited.

---

## ADR-009: Bluetooth thermal printing deferred — PDF receipts (print/share) for v1

**Status:** Decided 2026-08-26. **Supersedes ADR-002. Superseded by ADR-022 on 2026-09-11**, when
the client asked for thermal printing back and bought the hardware. The PDF receipt this ADR
introduced is unchanged and still in use; only the deferral is reversed.

**Context**

ADR-002 committed Phase 1 to a Bluetooth Classic ESC/POS spike against real hardware, flagged in the
brief itself (§1.1.5, §13) as the single most likely thing to sink this project — printer-model-specific
command dialects, raster logo quirks, and paper-width variance, none of which can be de-risked without
hardware nobody has bought yet (OQ4). The client has now decided: **defer thermal printing to a later
version.** v1 needs a receipt, not necessarily a thermal one.

**Decision**

Replace the ESC/POS path with a **PDF receipt**, generated on-device, offline, immediately on sale/hire
completion — using **`expo-print`** (`printToFileAsync` for the PDF, `printAsync` for printing) and
**`expo-sharing`** (`shareAsync` for email/WhatsApp/anything else installed). Both are official Expo SDK
modules, already compatible with the dev-build architecture ADR-001 assumed, so this adds no new native
dependency beyond what the project already carries.

- **"Printable"** — `Print.printAsync()` opens Android's native print framework. This hands the
  printer-compatibility problem to the OS and the printer manufacturer's own driver, for *any*
  Wi-Fi/driverless printer — not just a specific Bluetooth SPP thermal model. It is a materially smaller
  risk surface than hand-rolling ESC/POS byte generation.
- **"Email or WhatsApp"** — `Sharing.shareAsync()` opens the standard Android share sheet with the
  generated PDF attached. The cashier picks Gmail, WhatsApp, or anything else installed; the receiving
  app owns its own send/retry/offline-queue behaviour. This costs nothing and adds no server dependency —
  consistent with `CLAUDE.md`'s "prefer the platform" convention.
- The PDF itself is built from a pure HTML-template function in `packages/core` (`receipt.ts`), fed
  typed transaction/hire/payment data and returning an HTML string — no framework import, unit-testable
  without a device, and easier to lay out correctly than raster ESC/POS commands ever were (a real logo
  image, real typography, no 42-column monospace constraint).

**What this explicitly does not decide:** whether the shop wants *automated* server-initiated email
delivery (system sends to a stored customer email with no cashier action, via a transactional email
provider) as opposed to the cashier picking "share → Gmail" by hand. That's a real infra choice — it
needs a provider, a cost line against OQ6's budget question, and a decision about whether it's wanted at
all — so it is **not** built now. Tracked as **OQ25**, not assumed.

**Consequences**

- `CLAUDE.md` rule 10 is reworded: "commit locally first, queue the *print job*" becomes "commit locally
  first, generate the receipt PDF second" — the sale still never waits on anything printer- or
  network-related.
- Phase 1's exit criterion changes from "a receipt prints from the tablet to the real printer" to "a PDF
  receipt generates offline from a completed sale and can be printed or shared." No hardware purchase
  blocks Phase 1 anymore.
- `react-native-esc-pos-printer` and `@point-of-sale/receipt-printer-encoder` (ADR-002's candidates) are
  dropped. If/when thermal printing is picked back up in a later version, ADR-002's library choice and
  fallback plan are still the right starting point — this ADR defers that work, it doesn't invalidate it.
- OQ4 (printer purchase) and OQ5's Bluetooth-compatibility half are no longer blocking anything; OQ22
  (which mobile number to print) still matters just as much on a PDF as it did on thermal paper.

---

## Data model — ERD

Deposits and stock are both derived from append-only ledgers. Nothing below carries a mutable
quantity or balance that a client can write.

```mermaid
erDiagram
    stores ||--o{ devices : has
    stores ||--o{ staff : employs
    stores ||--o{ hire_policies : "effective-dated"
    stores ||--o{ damage_fee_tiers : configures

    categories ||--o{ products : groups
    products ||--o{ product_variants : "has variants"
    institutions ||--o{ price_lists : "bulk pricing"
    price_lists ||--o{ price_list_items : contains
    product_variants ||--o{ price_list_items : "priced in"

    product_variants ||--o{ stock_movements : "append-only"
    product_variants ||--|| stock_levels : "derived from"
    stocktakes ||--o{ stocktake_lines : contains

    shifts ||--o{ transactions : "rings up"
    shifts ||--o{ cash_movements : "pickups/payouts"
    staff ||--o{ shifts : opens
    devices ||--o{ transactions : records

    transactions ||--o{ transaction_lines : contains
    transactions ||--o{ payments : "settled by"
    transactions ||--o| hire_agreements : "may create"

    customers ||--o{ hire_agreements : signs
    customers ||--o{ reservations : places
    customers ||--o{ orders : places

    hire_agreements ||--o{ hire_lines : contains
    hire_agreements ||--o{ hire_returns : "returned via"
    hire_agreements ||--o{ deposit_ledger : "append-only"
    hire_returns ||--o{ hire_return_line_events : "per line"
    hire_lines ||--o{ hire_return_line_events : "returned in"

    reservations ||--o{ reservation_lines : contains
    product_variants ||--o{ reservation_lines : holds

    orders ||--o{ order_lines : contains
    orders ||--o| deliveries : "may ship via"
    orders ||--o{ account_payments : "paid on account"
    institutions ||--o{ orders : "invoiced to"

    stores ||--o{ audit_log : records
```

**Critique of §6, and what changed**

| § 6 said | Built instead | Why |
|---|---|---|
| `hire_agreements.total_deposit_held` | `deposit_ledger` — append-only `held` / `refunded` / `forfeited` / `applied_to_fee` events | A stored balance is a mutable quantity by another name; it has the exact conflict hazard §5.2 forbids for stock. "Deposits currently held" is a `SUM`, and the three reportable figures fall out for free. |
| `hire_returns` as one row per return | `hire_returns` + `hire_return_line_events` | Partial returns are normal (a cap back, gown not yet). Fees and condition are per line, not per return event. |
| `institution` as a field | `institutions` table | Needed by bulk pricing (`price_lists`), invoice-on-account and statements (OQ14). |
| `roles` table | `staff.role` enum | ADR-004. |
| `stock_levels.qty_reserved` (queried) | Kept, and now load-bearing | ADR-003 — reservations need it. |
| Nothing on policy versioning | `hire_policies` with `effective_from` | ADR-007. |
| Nothing on delivery | `deliveries` with provider enum | OQ13. |
| Nothing on account receivables | `orders.payment_terms_days` + `account_payments` | OQ14. |

---

## ADR-010: Two-tier auth — device identity on the tablet, personal identity in admin

**Status:** Decided 2026-08-26.

**Context**

Writing the auth layer surfaced a gap the schema didn't make explicit. `stores_update`'s RLS policy
(`20260826120100_core_ops.sql`) requires `ebc.auth_role() in ('owner', 'manager')` — a role read out of
the requesting JWT's `app_metadata`. That's correct *if* the caller has a personal Supabase Auth session
carrying their real role. But BRIEF §5.3's shared-tablet pattern is explicit: **the device** authenticates
once with a long-lived account, and individual cashiers unlock with a **locally-verified** PIN — no
network round-trip, so it works offline. A single tablet is used by both a cashier and a manager in the
same shift. If the tablet's own Supabase session tried to carry "the current user's role," that role would
have to change every time someone unlocks with a different PIN, which either means minting a fresh
Supabase session per PIN-entry (defeats "verified locally," requires network, breaks offline unlock) or
leaves a stale role sitting in a cached JWT.

**Decision**

Two identity models, deliberately different, for two deliberately different users:

- **The POS tablet gets one shared device identity.** A Supabase Auth account provisioned per device
  (`app_metadata.store_id`, `app_metadata.role = 'device'`) is created once and its session persists
  indefinitely (`expo-secure-store`). This identity's Postgres-level privilege is intentionally the
  **lowest** in the system — `'device'` matches no role check anywhere in the schema (`stores_update` is
  the only role-gated policy, and it only ever accepts `'owner'`/`'manager'`) — so a lost or stolen tablet
  cannot rewrite store settings, tax config, or hire policy even with valid credentials.
- **Admin portal users get personal Supabase Auth accounts.** Owner and manager sign in individually
  (email/password) from the web app, and *their* JWT genuinely does carry their role — because they
  aren't sharing a device with someone at a different privilege level mid-session, `ebc.auth_role()` means
  what it says for them.
- **Staff-level authorization on the tablet (BRIEF §5.3's "manager PIN required for voids, refunds,
  price overrides…") happens entirely at the app layer, not at the RLS layer.** `packages/core/auth.ts`'s
  `canPerform()`/`needsApproval()` gate the UI action locally; the resulting write is still made through
  the device's own low-privilege session, and the *fact* of who approved it is data — `staff_id` on the
  transaction, `approved_by_staff_id` on the override, an `audit_log` row — not a Postgres permission.

**Rationale**

RLS's job in this schema is tenant isolation (`store_id` scoping) — every table's policy proves that, bar
one. Re-purposing it to also enforce intra-store, per-staff authorization on a device that by design has
no stable per-staff session would require breaking the "verified locally, works offline" requirement to
fix a problem RLS doesn't actually need to solve here: a stolen tablet is already a bigger exposure than
"can this Postgres row be inserted," and the mitigation for that is the device's privilege ceiling, not a
role claim that would have to be re-issued every PIN unlock.

**Consequences**

- New Edge Function `supabase/functions/provision-account` is the only path that creates a device or
  staff/admin Supabase Auth account and sets its `app_metadata` — this can't be done from a client, since
  `app_metadata` requires the service-role key. It requires the caller to already be an authenticated
  owner/manager (bootstrapping the very first owner account is therefore a one-time manual step, not a
  self-service flow — appropriate for a one-store business, not worth building an invite system for).
- `staff.pin_hash` is synced to the device over the device's own (low-privilege) session — reading it
  requires no elevated role, only `store_id` match, which is correct: the hash is meaningless without the
  PIN, and verification happens locally via `packages/core`'s `verifyPin()`.
- If a second store or a higher-trust device model is ever needed, this ADR is the one to revisit — not
  ADR-001's sync decision, which is unaffected by any of this.

---

## ADR-011: One flat deposit per hire agreement, pooled at settlement (supersedes OQ23)

**Status:** Decided 2026-08-28.

**Context**

BRIEF §B6 originally stated the deposit policy as "amount per item type" — a customer hiring a gown and a
cap paid two separate deposits, summed. The client wants a single flat deposit per hire, regardless of how
many items are on it. This isn't an isolated checkout change: `settleHireReturn`'s return-side math computed
each line's own deposit release from that line's own `deposit_cents_per_unit`, so charging one flat amount
at checkout without also changing how it's released would overstate refunds — a hire of a gown (nominal
R250) and a cap (nominal R150) would compute R400 releasable against only R250 ever actually collected. That
is the normal case for any multi-item hire under this change, not an edge case, so the two sides had to move
together.

**Decision**

- **Checkout charges one flat amount**, sourced from the currently-effective `hire_policies.default_deposit_cents`
  (`apps/pos/app/index.tsx`, `packages/core`'s `applyFlatHireDeposit`), regardless of how many hire lines are
  in the cart. One `deposit_ledger` "held" entry is written per agreement (`hire_line_id: null`), not one per
  line.
- **`hire_lines.deposit_cents_per_unit` stays populated** with each item's own nominal figure
  (`product_variants.deposit_cents`) — it is no longer what's charged, but remains the correct basis for the
  damage/loss fee tiers' `pct_of_deposit` calculation, which is about an item's own configured value, not
  about what cash was collected.
- **Settlement pools deposit application across the whole return event**, not per line: each line's fees
  (late/damage/loss) are computed exactly as before, summed into one total, and one `depositPoolCents` —
  whatever remains of the agreement's flat deposit — is applied against that single total
  (`packages/core`'s `settleHireReturn`). One consequence stated plainly: which return event a fee lands on
  can matter. A large loss fee on an agreement's first partial return can consume the whole pool, leaving
  nothing to refund against a later, clean return on the same agreement — the natural behaviour of "one pool
  per agreement," not a bug.
- **The remaining pool is server-trigger-derived**, not client-computed: `deposit_ledger` never syncs down to
  a tablet (`TABLE_SYNC_SCOPE` "never" — it's a push-only ledger), so the tablet cannot read
  `deposit_balances` (the admin portal's live view) offline. `hire_agreements.deposit_remaining_cents`
  (`20260828120000_pooled_deposit.sql`) mirrors that view's math via a trigger on `deposit_ledger` insert,
  exactly the same "derive, don't mutate" shape `hire_lines.qty_returned`/`qty_lost`/`qty_damaged` already
  use — the client never writes it, only reads it back after it syncs down through `hire_agreements`
  (which does sync).

**Rationale**

Keeping `hire_lines.deposit_cents_per_unit` as each item's own collateral figure (rather than zeroing it, or
inventing a per-line split of the flat amount) avoids inventing a business rule the brief never specified —
CLAUDE.md rule 2. Pooling at the *return event* level, rather than trying to allocate the flat deposit across
items at *checkout* time, keeps the fee-calculation logic (`calculateLateFee`/`calculateDamageFee`) completely
unchanged; only how the pool is drawn down changes.

**Consequences**

- `docs/OPEN_QUESTIONS.md` OQ23 is resolved by this ADR (see that entry) — it no longer needs client
  confirmation, since "one flat deposit, pooled" is a strictly more specific answer than either of OQ23's
  original two options.
- `docs/BRIEF.md` §B6 updated to describe the flat, policy-driven deposit.
- The per-item `transaction_lines` "deposit" row (one per hire line) is gone — a hire's deposit is no longer
  itemized, only `transactions.deposit_total_cents` and the single `deposit_ledger` "held" entry represent it.
- `packages/core`'s `depositHeldEntries` helper and `LineSettlement`'s per-line deposit fields
  (`depositAppliedToFeesCents`, `depositRefundedCents`, `depositForfeitedCents`, `depositReleasedCents`) are
  removed — deposit application is agreement-level now, not per line.

---

## ADR-012: A cart pushes as one atomic batch, not row by row

**Status:** Decided 2026-08-28. Fixes a defect present since the schema was written.

**Context**

`ebc.validate_transaction_totals()` (`20260826120400_sales.sql`) is a `DEFERRABLE INITIALLY DEFERRED`
constraint trigger, and its own comment states the assumption it rests on: *"the header, its lines and its
payments arrive together and are checked once at COMMIT."*

They never did. ADR-001's outbox pushes **one row per HTTP request**, and each PostgREST request is its own
database transaction — so the deferral never spans the cart. The header committed alone, was validated
against zero lines, and was rejected:

```
Transaction ... totals do not match its lines (client sent 80000/0/0, lines give 0/0/0)
```

Every dependent row (lines, payments, hire_agreements, hire_lines, deposit_ledger) then failed its foreign
key, because the header it referenced had been rolled back. **No sale or hire has ever synced to the server
in this project's history** — the `transactions` table was still empty on the live database. Split payments
were unreachable for the same reason: the first payment insert would be checked alone against the full
total and fail.

This surfaced only when the first genuine end-to-end checkout was pushed from the tablet. Two earlier
fixes this session (`20260828130000`, `20260828130100`) corrected a real but *separate* bug in the same
function (a `CASE` expression referencing `new.transaction_id` on a `transactions` row, which PL/pgSQL
type-checks in every branch whether or not it is taken); they were necessary but not sufficient.

**Decision**

Restore the assumption rather than weaken the check. `public.apply_mutation_batch(jsonb)`
(`20260828140000_atomic_mutation_batch.sql`) takes an **ordered array of `{table, payload}` inserts and
applies them in one transaction**, so the deferred triggers fire exactly once, against the complete cart.

- Client side: `writeLocalBatch()` (`apps/pos/lib/sync/writeLocal.ts`) writes every row to local SQLite as
  before but queues **one** outbox entry with `op: "batch"`, whose payload is the whole bundle in
  parent-before-child order. `MutationOp` gains `"batch"`; `remoteClient.push` routes it to the RPC.
- Deliberately generic, not one RPC per flow: the outbox already stores `{table, op, payload}`, so the RPC
  replays exactly that shape. Sales, hires, returns, refunds, voids, reservations and orders all reuse it
  with no additional server code.
- `SECURITY INVOKER` (the default, chosen explicitly): the batch runs as the calling device under the same
  RLS policies as a direct insert. This is a transaction-boundary fix, **not** a privilege escalation.
  Table names are checked against a fixed allowlist and interpolated with `%I`; columns are resolved from
  `pg_attribute` (excluding `GENERATED` columns, which reject supplied values) and mapped through
  `jsonb_populate_record`, so a hostile or malformed payload can neither reach another table nor inject SQL.
- `on conflict do nothing`, so a retry after a lost ack is a no-op rather than a duplicate-key failure —
  the same idempotency the single-row path already relied on (client-generated UUIDv7 ids, rule 8).

**Rationale**

The alternative — letting rows arrive independently and relaxing the trigger to "sums must not exceed the
declared header" plus an after-the-fact mismatch report — was considered and rejected. It would have
weakened BRIEF §5.3's "never trust a client-computed total" from an enforced invariant into a report
someone has to read, on the money path, to work around a transaction-boundary problem that is fixable
directly.

**Consequences**

- Every multi-row flow is converted: `completeSale`, `hireCheckout`, `hireReturnTransaction`,
  `refundTransaction`, `voidTransaction`, `createReservation`, `createOrder`. Verified against the live
  database for a sale, a full hire, and a hire return (two transactions, return events and deposit ledger
  entries in one batch — the deposit balance and `hire_lines.qty_returned` triggers both fired correctly),
  with the test rows removed afterwards.
- The single-row `insert`/`update` push path stays for genuinely independent writes (a shift closing, a
  customer edit, a no-sale audit row, a payment against an existing order). Only sets whose rows are
  meaningless apart go through a batch. `hireReturnTransaction`'s `hire_agreements` status update is
  deliberately one of these: it is queued after the batch, so it pushes after it.
- A batch is all-or-nothing: a cart either lands complete or not at all. That is the desired property for
  financial records and matches how the local write already behaved (one SQLite transaction).
- Outbox entries queued **before** this change are single-row pushes of cart fragments. They can never
  succeed, since their header will always be validated alone; they have to be discarded, not retried.
- ADR-001 is unaffected: this is still a hand-rolled outbox with watermark pulls, and nothing here
  reintroduces a sync framework. It only changes how many rows one queue entry carries.

---

## ADR-013: PIN work factor lowered to 8, with rehash-on-unlock and a guess lockout

**Status:** Decided 2026-08-28.

**Context**

PIN unlock took roughly 1.5–3.5s on the counter tablet (Lenovo TB-X606X). `bcryptjs` is pure JS by
deliberate choice (ADR-010 / `auth.ts`: no native binding, same code in RN, admin web and Vitest), and on
Hermes on low-end ARM hardware a cost-10 compare is genuinely that slow. Measured: ~69ms on a dev Mac,
which that tablet runs 20–50× slower. Cashiers hit this many times a shift, on the hot path.

Benchmarking also settled an earlier assumption: `bcryptjs`'s async API costs nothing versus sync (×1.0),
so the async conversion made earlier — which fixed a real UI freeze — was not itself the slowness. The
work factor was.

**Decision**

- **`SALT_ROUNDS` 10 → 8** (~4× faster).
- **Rehash on unlock**: `needsRehash()` detects a hash written at a higher cost; `staffSession` re-saves it
  at the current factor in the background after a successful verify. Fire-and-forget and fully swallowed —
  the person is already verified and the till must open.
- **Guess lockout**: `pinLockoutMs()` locks a staff member's PIN entry after 5 consecutive failures, for
  30s → 60s → 300s, capped. In-memory only, resetting on app restart.

**Rationale**

The work factor protects the hash against *offline* brute force. But a 4–6 digit PIN has only 10⁴–10⁶
possible values: an attacker holding the hash exhausts that in seconds to minutes at cost 10 just as at
cost 8. The PIN's own entropy is the binding constraint, so the work factor was buying very little real
resistance while costing seconds on every unlock. What actually defends this is limiting exposure of the
hash (store-scoped RLS, device-scoped sync) and rate-limiting guesses — which is why the lockout ships
alongside, closing a real gap: nothing previously limited PIN attempts at all.

Lockout is escalating-but-capped and non-durable on purpose. A permanent or manager-only-clearable lock
would strand a cashier mid-queue on graduation day over a mistyped PIN; a real attacker still pays
meaningful time, which is the point.

**Consequences**

- `staff` joins the push allowlist (`SyncTable`), for `pin_hash` only. It **must** round-trip to the
  server: `staff` is pulled at "full" scope, so a device-only rehash would be clobbered by the next pull.
  `apply_store_rls('staff')` already permitted a store-scoped update, so no server-side privilege widens —
  this only lets the client push what RLS already allowed.
- Existing hashes stay at cost 10 (bcrypt embeds cost) and remain slow for exactly one unlock each, then
  migrate silently.
- If PIN length is ever raised meaningfully (say 8+ digits), the work factor becomes worth revisiting —
  at that point entropy stops being the binding constraint and the cost factor starts mattering again.

---

## ADR-014: The admin portal becomes responsive to phone width (revises BRIEF §7.2)

**Status:** Decided 2026-08-31. Revises the "Web (desktop)" line in `BRIEF.md` §5 (roles table).

**Context.** The brief scoped the admin portal to a desktop browser, and it was built that way: one
`w-60` sidebar always on screen, 24 tables sized for a laptop, and 6 responsive breakpoints across 31
route and component files. The owner then asked for something the brief never anticipated — *"I want
admin to be able to use the phone when they are on the road to login and address matters that may need
their attention. Sometimes a laptop is not always available at hand."*

That is a genuine operating requirement, not a preference. Graduation season is bursty; the person who
approves a write-off or checks an exception is frequently not at a desk. Against that, the portal at
phone width was not merely cramped, it was unusable: a fixed 240px rail consumed two thirds of a 375px
screen before any content rendered, and 19 of 24 tables sat in `overflow-hidden` cards that clipped
rather than scrolled, putting columns permanently out of reach.

**Options.**

1. *Leave it desktop-only.* Cheapest, and defensible on the brief as written — but it declines a
   stated business need for a portal that is already a web app and already authenticates fine on a phone.
2. *A separate mobile view or app.* A second surface to build, secure and keep in step with the first,
   for one user on an occasional path. Disproportionate for a single-store business.
3. *Make the existing portal responsive, with tables scrolling horizontally.* One codebase, one set of
   routes, one set of RLS-bound queries.
4. *As above, but replace tables with card-per-row layouts at phone width.* Reads better, but it is a
   rewrite of all 24 tables and a large regression surface for a portal whose main home is still a laptop.

**Decision.** Option 3. The sidebar becomes an off-canvas drawer below `lg` and stays a static column
above it; the report tab strip and every data table scroll horizontally instead of clipping; `PageHeader`
wraps rather than squeezing its title; dialogs keep a gutter instead of meeting the screen edges. Tables
stay tables — confirmed with the owner, who chose horizontal scroll over per-screen card layouts.

**Consequences.**

- Nothing changes at desktop width. Every responsive rule is a `lg:`/`md:`/`sm:` override on top of the
  existing layout, so the laptop experience is byte-identical apart from `PageHeader` wrapping (which
  fixes crowding that was already visible at ~900px with three header controls).
- A 20-column table like Orders still means sideways swiping on a phone. That is a deliberate trade,
  revisitable per screen if a particular one proves painful in use — option 4 remains open incrementally.
- `overflow-hidden` → `overflow-x-auto` on the table cards also fixes a real defect at desktop width:
  the exceptions report has a `whitespace-nowrap` timestamp column that clipped out of reach on a narrow
  window, with no scrollbar to recover it.
- The portal is not *optimised* for phones and is not claimed to be. Bulk work — CSV import, catalogue
  editing, a stocktake — remains a laptop job. The phone path is for signing in, seeing what needs
  attention, and acting on it.
- Untested on a physical device at the time of writing: verified by breakpoint review and compiled CSS,
  not by a real phone. Worth a pass on the owner's actual handset before it is relied on in the field.

---

## ADR-015: An owner is group-level; everyone else is branch-scoped

**Status:** Decided 2026-09-02. Foundation for the two-branch expansion.

**Context.** The business is going from one shop to two, each with its own name, staff and prices. The
schema was ready for this — `store_id` has been on every table since day one under Hard Rule 7,
*"even though there is one store today"* — but access was not. `ebc.auth_store_id()` returns the single
store on the caller's JWT and all 113 policies read `store_id = ebc.auth_store_id()`.

That is correct for branch staff and wrong for the owner. Signed into Branch A, an owner could not see
Branch B at all: no consolidated takings, no answer to "how much stock did I send to Florida", and no way
to record a transfer, because a transfer touches two stores and one session could only ever write to one.

**Options.**

1. *Leave it, and give the owner a login per branch.* No code change, but no group view of anything, and
   the owner would have to sign out to answer a question about the other shop. It also makes every
   group-level report impossible rather than merely absent.
2. *A `staff_stores` membership table.* Most general: anyone can belong to any set of branches. It is
   also the most machinery — a join on every policy, a UI to manage memberships — for a business with two
   shops and one owner.
3. *Role decides breadth.* An owner reaches every branch; managers, cashiers and devices reach their own.

**Decision.** Option 3, via `ebc.can_access_store(uuid)`: true when the store is the caller's own, or when
the caller is an owner. Every policy's store predicate was rewritten to call it.

Option 2 remains the upgrade path if a second owner ever needs to be confined to one branch, or a manager
needs two. Nothing here forecloses it; `can_access_store` is the single place that would change.

**Consequences.**

- Branch staff are unaffected. Verified per role against the live database: a manager and a device each
  see their own branch and are refused another; an owner sees both.
- **Breadth changed, permission did not.** The role checks from ADR-012's hardening are preserved
  verbatim — a manager still cannot rewrite prices for their own branch, let alone another's. 37 policies
  carried a role check before this migration and 37 carry it after.
- Rewritten by substituting only the store predicate rather than regenerating from a template. The 113
  policies are not uniform — `stores` scopes by `id`, `staff` is hand-written, 37 carry role checks — and
  regenerating would have silently flattened those differences. The migration asserts that zero policies
  still reference `auth_store_id()` directly and fails if any survived.
- An owner can now write to either branch. That is deliberate: they must be able to price Branch B's
  catalogue and record stock sent to it. It does mean an owner acting in the portal should always be
  clear about which branch they are affecting — a UI concern this ADR creates and does not solve.
- The generator functions were updated too, so a table added later inherits the new rule instead of
  quietly reintroducing the old one.
- An owner needs to know *which* branch they are looking at, so they also get an active branch, sent as
  the `x-active-store` header and applied by RLS. With none set they see every branch, which is what makes
  group reporting work.
- The header is a **filter, not a permission**: it only ever narrows an owner, and is ignored for every
  other role. Verified against the live database that a manager sending `x-active-store` for another
  branch gains nothing — their branch stays fixed by the JWT. Forging it is possible and pointless.
- `stores` deliberately ignores the filter, or selecting a branch would remove every other branch from
  the switcher and leave no route back.
- Switching branch reloads the portal. supabase-js fixes global headers when the client is built, and the
  reload also drops every cached query from the previous branch — showing one shop's stock under the
  other's name, even briefly, would be worse than a flicker.

---

## ADR-016: A branch's prices come from a price list, with the variant as the fallback

**Status:** Decided 2026-09-02. Phase 3 of the two-branch expansion.

**Context.** Each branch sets its own prices. The variant already carries sale, hire and deposit figures,
and `price_lists` / `price_list_items` have existed since the original schema — per store, optionally
scoped to one institution, date-ranged — but nothing has ever read them.

That last part had a cost nobody had noticed: both tables are marked `"full"` in `TABLE_SYNC_SCOPE`, so
every tablet has been trying to pull them into local tables that were never created. Each sync cycle threw
twice and, because a pull failure is trapped per table, said nothing beyond a permanent warning badge.

**Options.**

1. *Per-branch columns on the variant* — `florida_sale_price_cents` and so on. Trivial today, absurd at
   three branches, and every new branch is a migration.
2. *A variant row per branch.* Duplicates every descriptive field, so a corrected size or colour has to be
   applied twice, and the two copies drift.
3. *Use the price list tables that already exist.* A variant keeps one set of base prices; a branch
   overrides what it chooses to.

**Decision.** Option 3. `packages/core/src/pricing.ts` resolves the answer as pure, tested functions:
an institution's list beats the general one; a later `effective_from` beats an earlier; ties break on id so
the same inputs always give the same price; and no list at all is a normal state, not an error.

**Consequences.**

- A `null` on a price list item means "this list does not set that figure", so the variant's price stands.
  It explicitly does not mean "not sold here" — that is an availability rule nobody has stated, and
  inventing it would silently stop a branch selling something (CLAUDE.md rule 2). Per-branch availability,
  if ever wanted, needs its own flag and its own decision.
- The POS resolves prices **once**, in `useCatalogue`, so grid, cart, checkout and receipt all read one
  already-correct number. Resolving at each point of display would mean every caller repeating the rules,
  and the first to forget charges the wrong price.
- Institution pricing is deliberately not applied when the grid is drawn: no customer is known then. A
  price that changes once one is chosen belongs to checkout, and that is still to be built — until it is,
  an institution's negotiated rate applies in the admin portal but not at the counter.
- The date is taken in Africa/Johannesburg, not from the device clock. A tablet left on UTC would switch
  to tomorrow's prices two hours early every evening.
- Local schema v12 adds both tables to the tablet, which also silences the sync errors described above.
- Effective dates are inclusive at both ends. A list "running to the 30th" applies on the 30th; off by one
  and every customer on that date is mischarged.

---

## ADR-017: A stock transfer is two recorded events, not one

**Status:** Decided 2026-09-02. Phase 5 of the two-branch expansion.

**Context.** One branch runs short of a size and the other has spare, so stock moves between them. The
brief never anticipated this — the stock ledger had no reason for it, and every movement belonged to
exactly one store.

Two things make a single "transfer" row wrong. It spans two stores, and after ADR-015 only an owner can
write to both — a Florida manager cannot credit stock to another branch, nor should they be able to. And
it would show the gowns arriving at the moment they left, while they are in fact in a car on the N1.

**Options.**

1. *One movement with a `to_store_id`.* Smallest schema. Needs a cross-store write, so branch managers
   could not use it at all, and there is no moment at which the stock is in neither shop.
2. *An owner-only transfer, written across both stores at once.* Preserves a single record, but makes the
   owner a bottleneck for an operational task, and still cannot represent goods in transit.
3. *Two independently recorded events joined by a transfer record.* The sender records what left; the
   receiver records what arrived.

**Decision.** Option 3. `stock_transfers` + `stock_transfer_lines` carry the intent; the stock itself
moves through the existing ledger as `transfer_out` and `transfer_in` movements.

**Consequences.**

- **In transit is a real state.** Between the two events the stock is off the sender's shelf and not yet on
  the receiver's, which is the truth. A single combined write would have hidden it.
- **Neither branch writes to the other's stock.** RLS lets both see a transfer, only the sender create it,
  and the trigger `guard_transfer_transition` enforces what policies cannot express: only the receiving
  branch may mark it received, only the sender may cancel, and neither may re-transition it afterwards.
  Verified against the live database — a sender attempting to receive its own transfer is refused.
- **Discrepancies survive.** `qty_received` is recorded as counted, so five sent and four arrived stays
  visible as a shortfall rather than quietly becoming four sent. It is nullable, not defaulted to zero, so
  "not yet received" is distinguishable from "received, none arrived" — the second is a loss worth
  investigating.
- `apply_stock_movement` needed no change: its default branch already applies `qty_delta` to
  `qty_on_hand`, which is right for both directions.
- Whether a shortfall should raise an exception is **not** decided here. It is a real candidate — stock
  lost between two shops is exactly what an exceptions report is for — but the threshold and the
  responsibility are a business call, and inventing them would be Hard Rule 2. Raised as OQ28.

---

## ADR-018: Counting stock in is online-only (a bounded exception to Hard Rule 9)

**Status:** Decided 2026-09-02. Narrows Hard Rule 9 for one screen; does not weaken it elsewhere.

**Context.** `CLAUDE.md` rule 9 makes offline a first-class state: anything the tablet does must work with
the network off. Receiving a branch transfer is the first thing built that does not fit.

A transfer is a handshake between two branches, and its status is a state machine — sent, then received or
cancelled — rather than an event. Everything else the tablet writes is an event: a sale happened, stock
moved, a payment was taken. Events queue and replay in any order without contradicting each other, which
is precisely why the hand-rolled outbox works at all (ADR-001).

A state machine does not. Two branches offline at once could each decide the same transfer's outcome, and
the ledger has no way to say which is true — unlike two tills selling the last gown, where both sales are
real and the oversell is simply reported.

**Options.**

1. *Queue the receipt like any other write.* Consistent with rule 9, and wrong: it can produce a transfer
   received twice, or received and cancelled, with no principled resolution.
2. *Model the receipt as an event and derive status from it.* Would restore offline capability honestly,
   and is the right answer if this ever needs to work offline. It is materially more design — an event
   stream per transfer, with the status projected — for a task nobody does at the counter under pressure.
3. *Online-only, stated plainly in the UI.*

**Decision.** Option 3 for now, with option 2 recorded as the upgrade path.

**Consequences.**

- **Selling never waits on this.** The sell path stays fully offline; this is a back-office task, and the
  gowns are physically present whether or not they have been counted in.
- The screen says what to do when it cannot reach the server rather than surfacing a transport error a
  cashier cannot act on.
- An untouched quantity means "all of it arrived", the common case. Making a cashier retype numbers that
  already match invites the typo it was meant to prevent.
- If transfers ever need to be received offline, option 2 is the route and this ADR should be superseded
  rather than quietly bent.

---

## ADR-019: An institution's prices are applied at checkout, visibly

**Status:** Decided 2026-09-02. Completes ADR-016 at the counter.

**Context.** ADR-016 gave each branch its own prices and let a price list be scoped to one institution.
The tablet applied the branch's list but never the institution's, because the product grid is drawn before
anyone knows who is buying. A university's negotiated rate therefore worked in the portal and not at the
till — the one place it is actually charged.

**Options.**

1. *Ask who the customer is before the basket.* Correct prices from the first tap, and wrong for the shop:
   most sales are walk-ins, and demanding a customer before a cap can be scanned slows every one of them
   to serve the few.
2. *Re-price silently when the customer is chosen.* Correct totals, and the worst option: a figure the
   cashier read aloud changes while they are standing there, with nothing on screen saying why.
3. *Re-price when the customer is chosen, and say so.*

**Decision.** Option 3. Choosing a customer re-prices the basket through their institution's list, and the
checkout states what moved and in which direction.

**Consequences.**

- **Only an institution's own list re-prices.** The general list already priced the grid, so re-applying it
  would change nothing while implying a special rate had been found.
- **A hire line is quoted the hire price and a sale line the sale price.** Not a rounding concern: a hire
  priced at the sale figure charges a graduate the full cost of a gown they hand back. Tested.
- **Approved discounts are never re-based.** A discount was authorised against a specific figure with a
  reason recorded (OQ26); moving it silently would change an approved amount without a second approval.
- **Zero is a price, not an absence** — a free cap on a negotiated list is a real figure.
- A customer created at the counter is a walk-in with no institution. Attaching someone to an institution
  has pricing consequences and is an admin decision, not a mid-sale guess.
- It works offline: the lists are on the tablet (local schema v12), so a Wits graduate gets the Wits price
  with the network down.
- Clearing the customer clears the notice, but **does not restore the old prices**. Nothing yet re-runs the
  walk-in resolution over a basket, so a cashier who picks the wrong customer should clear the basket
  rather than trust the totals. Worth fixing before this sees a real graduation.

---

## Proposed repo tree (Phase 0 output — refine as phases land)

```
apps/
  admin/                React 19 + Vite + TS + Tailwind + shadcn/ui, TanStack Query/Router
  pos/                  Expo (dev build) + expo-router, NativeWind, expo-sqlite
packages/
  core/                 Pure domain logic: pricing, VAT (switchable off), deposits, late/damage fees,
                         stock projection, receipt formatting. No framework imports. Vitest.
  sync/                 Outbox queue, push/pull loop, watermark tracking, retry/backoff — pure TS
                         against injected adapters (see ADR-001)
  db/                   Generated Supabase types, zod schemas, shared query helpers
  ui/                   Design tokens shared across web + native (colour, type, spacing)
supabase/
  migrations/           Declarative SQL, RLS policies, Postgres functions. No seed data.
                         Pushed live 2026-08-26 to project ebc-gowns-pos (eu-west-2):
                         35 tables (RLS on every one — 0 offenders per
                         assert_all_tables_have_rls()), 21 enums, 3 derived views.
  functions/            Edge functions: receipt numbering, reporting aggregates, exports
docs/
  BRIEF.md
  DECISIONS.md          (this file)
  OPEN_QUESTIONS.md
  RUNBOOK.md            (added Phase 7)
  TESTING.md            (added as test strategy is implemented)
media/
  ebc_gown_logo.png
CLAUDE.md
```

---

## ADR-020: Price scope beats price date, and a quantity tier is chosen before its price is read

**Status:** Decided 2026-09-02. Extends ADR-016 and ADR-019. Implements §5 of the catalogue-restructure brief.

**Context.** A price list could be aimed at one institution or at everybody, and nothing in between. The
supplier sheets do not work that way: they price *groups* — UNISA, UJ, WITS, UP, UFS and NWU share one
column, TUT, DUT, UL and UCT share another. Expressing that with the old shape meant six identical lists
for group A, maintained six times and drifting apart the first time someone updated five of them. The
sheets also discount bulk purchases from ten upwards, which had no representation at all.

`price_list_scopes` and `price_list_item_tiers` (Phase 1) hold both. This ADR records how the resolver
chooses between them, because two of the choices are not obvious and both cost money if taken the other way.

**Decision 1 — specificity beats date, always.** A list aimed at this exact institution beats one aimed at
a group it belongs to, which beats a general list, *regardless of which was published more recently*.

*Why:* the alternative is that date wins across tiers. Then publishing a general price list — a routine
admin action — silently overwrites every negotiated rate that happens to be older, which is all of them.
A negotiated figure is deliberate; a general list is a default. A default must not overwrite a decision.
Within a tier, later still beats earlier, unchanged from ADR-016.

**Decision 2 — the quantity tier is chosen by quantity alone, before its price is looked at.** The winning
tier is the highest `min_qty` at or below the line quantity. If that tier's price is null, the price falls
through to the item, then to the variant. It does **not** fall to the next tier down.

*Why:* falling to the tier below would sell fifty at the price of ten. A null tier price means "this break
sets no price of its own", not "this break does not exist".

**Decision 3 — an unmatched scope is ignored, not disqualifying.** A list carrying scopes for two
institutions applies to both, at institution specificity, and to nobody else. A list with no scope rows at
all falls back to the deprecated `price_lists.institution_id`.

*Why on the fallback:* both apps still select the old column. Reading an empty `scopes` as "global" would
leak a university's negotiated rate to walk-ins; reading it as "aimed at nothing" would silently switch off
every list the unmigrated apps load. Falling back reproduces exactly what those callers mean today, and the
fallback disappears when Phase 5 moves them onto scopes.

**Consequences.**

- `priceVariant` returns an `explanation`: the list that won, the scope tier it won on, the quantity tier
  that applied, and whether each figure came from the tier, the item or the variant. Staff are asked "why
  is it this price?" at the counter constantly; this is the answer, and it makes the tests readable.
- The explanation names the winning list even when every figure fell through to the variant. "This list
  sets no price for this item" is a real answer; a blank one looks like no list was found.
- `null` still means not-overridden and `0` still means a real price of zero, now across three levels
  instead of two. Every fallthrough uses `??`, never `||`, and each one is asserted in a test — a `||`
  here would charge full price for something the owner agreed to give away.
- Tiers carry a sale price only. Nobody hires forty gowns at a discount, so hire and deposit have no tier
  to come from and their source can never be `tier`.
- `selectPriceList` keeps its old signature and behaviour for existing callers.

---

## ADR-021: A stock CSV is a count, not a level — it writes movements

**Status:** Decided 2026-09-02. Departs from §6.8 of the catalogue-restructure brief.

**Context.** The brief specifies a `stock_levels.csv` carrying `qty_on_hand`, `qty_reserved` and
`qty_on_hire`, imported to set those figures. `stock_levels` is a derived table: every quantity in it comes
from summing `stock_movements`, and CLAUDE.md rule 4 forbids a client updating a quantity column directly.

Importing levels would break that in a way that does not announce itself. The row would be right for about
a minute, then the next sale would apply a movement, the trigger would recompute the level from the ledger,
and the imported figure would vanish with nothing to say it had ever been there. Worse, until it did, the
ledger and the level would disagree — and the ledger is what every report, every transfer and every
oversell check reads.

**Options.**

1. *Import levels as specified.* Matches the brief, breaks rule 4, and produces a number that silently
   reverts.
2. *Drop stock from the import set.* Safe, and leaves the shop typing a 400-line stock take by hand into a
   tablet, which is the job the CSV existed to do.
3. *Import the count, write the difference as a movement.*

**Decision.** Option 3. The template is `stock_counts.csv`: `sku`, `branch_code`, `qty_counted`, `reason`.
The importer reads the derived level, works out the difference, and writes one adjustment movement per
variant that differs. The level then follows from the ledger the way it always does.

This is not a workaround — it is what a stock take actually is. A physical count does not overwrite
history; it records that the shelf disagreed with the books by a given amount on a given day, which is
exactly a movement with a reason.

**Consequences.**

- The count is auditable. Who imported it, when, and by how much each bin moved are all on the ledger, and
  a variance that turns out to be theft is still visible next month. An overwrite would have erased it.
- `qty_on_hand`, `qty_reserved`, `qty_on_hire` and `qty_available` stay in the template as **read-only**
  columns: exported so the counter can see what the system thinks before they write their figure, ignored
  on import. Round-tripping an export therefore cannot accidentally write them.
- `qty_reserved` and `qty_on_hire` are not importable at all. Both are consequences of live reservations
  and hires; a spreadsheet asserting a gown is on hire when no hire agreement exists would corrupt the
  return flow.
- A count matching the system produces no movement, not a zero-quantity one. An empty ledger row is noise.

---

## ADR-022: Bluetooth thermal printing, on the hardware the shop actually bought

**Status:** Decided 2026-09-11. **Supersedes ADR-009** (which superseded ADR-002).

**Context**

ADR-009 deferred thermal printing to a later version and replaced it with a PDF receipt, because
the risk it carried — printer-model-specific command dialects, raster logo quirks, paper-width
variance — could not be de-risked without hardware nobody had bought (OQ4). It closed by saying
not to reintroduce ESC/POS "without the client asking for it back".

The client has asked for it back, and has bought the hardware: **GOOJPRT PT-210**, one per branch,
same model everywhere. That removes the reason for the deferral. The unknowns ADR-009 named were
all "which printer?" questions, and there is now an answer.

**Decision**

Print every receipt to the counter's own Bluetooth printer, and keep the PDF.

- **Both receipts, not one.** `renderReceiptHtml` still produces the PDF that goes to WhatsApp and
  email; `renderReceiptEscPos` produces the paper one. They are separate renderers because they are
  separate media — a thermal head takes characters and control bytes at a fixed column count, with
  no layout engine, no wrapping and no proportional font. Trying to derive one from the other would
  have compromised both.
- **Pure and tested in `packages/core`.** The only way to know a line fits 32 columns is to assert
  that it fits. Everything about the receipt's shape is decided by counting characters, so it
  belongs with the money code and not in a component.
- **Bluetooth Classic SPP**, via `react-native-bluetooth-classic`. Established by pairing the
  hardware — PIN 0000, advertising as PT210A — not by reading a spec sheet that says only "BT".
  Classic and BLE share no abstraction, so this decided the dependency outright.
- **Pairing stays in Android Settings.** Rebuilding it in-app would mean scanning, which costs
  BLUETOOTH_SCAN and location. The app asks for BLUETOOTH_CONNECT alone and lists bonded devices.
- **Printing never blocks a sale.** Hard Rule 10 is unchanged: the sale commits, then the receipt
  prints; a printer that is asleep, out of paper or out of range queues it and says so. The client
  asked for printing to be "mandatory", and this is the reading of that which does not stop trade
  when a battery dies.

**Consequences**

- Native code, so the app can no longer be updated purely over the air for printing changes. The
  module is required lazily and its absence treated as a normal state, so a tablet on an older
  build keeps selling.
- The printer is chosen per tablet and not synced. A branch setting would hand one shop another
  shop's MAC address.
- No logo on the thermal receipt. At 384 dots a raster mark is grey mush and roughly doubles the
  time the printer holds the counter; the trading name in double height reads better. The PDF still
  carries the real logo.
- **Verified on the hardware**, not only in tests: all branches, all devices, 2026-09-11. Three
  faults were found this way and only this way — a buffer overrun that jammed the printer, a
  double-width command that halved the line, and a success message claiming more than SPP can tell
  us. None of them were visible in a passing test suite.

**What this does not include**

A raster logo, barcodes or QR (the PT-210 supports all three), a shift-close Z-report, and a
persistent retry that survives the app being killed. None were asked for.

## ADR-023: The SPA rewrite must not swallow asset requests, and a stale tab heals itself

**Context**

The admin portal white-screened on every tab click, minutes after a deploy, showing the error
boundary's "Something went wrong". The build was clean and the deploy was READY. Every tab failed
at once, which is the tell: not one broken page, but a broken *load* of any page.

Routes are code-split (`autoCodeSplitting: true`), so each tab is a separate file named by content
hash. A browser tab left open across a deploy still holds the previous build's filenames. Those
files no longer exist.

Two things turned a routine stale tab into an outage:

- The catch-all rewrite `/(.*) → /index.html` matched `/assets/` too, so a missing chunk answered
  **200 with index.html** rather than 404. The browser asked for a JavaScript module, received
  HTML, and refused to execute it — reporting a MIME-type error instead of a missing file. The
  `immutable` cache header on `/assets/(.*)` then pinned that HTML response for a year.
- Nothing in the app recognised a stale build as a thing that happens every time we deploy.

**Options**

1. Do nothing and tell staff to hard-refresh. Free, and wrong: it recurs on every deploy, and the
   message sends somebody hunting a bug that does not exist.
2. Drop the `immutable` header so chunks revalidate. Costs the cache on every asset, every load,
   to fix a problem that only exists at deploy time. The file no longer exists — revalidating does
   not bring it back.
3. Exclude `/assets/` from the rewrite so a missing chunk 404s honestly, and teach the app to
   recognise the failure and reload once.

**Decision**

Option 3.

- `"source": "/((?!assets/).*)"` — the negative-lookahead-in-a-capture-group form Vercel's own
  documentation specifies for rewrites. A missing asset now 404s.
- The error boundary classifies dynamic-import failures and reloads, guarded by a **timestamp**,
  not a flag. A flag set for the life of the tab would stop the second deploy of the day healing;
  an unguarded reload would spin forever on a genuinely broken build. Inside a 30-second window it
  stops and shows the error instead.
- When it cannot recover it says "The portal has been updated", not "Something went wrong".

**Consequences**

- Comments cannot live in `vercel.json`: the schema sets `additionalProperties: false` almost
  everywhere, and a `_comment` key inside a rewrite **failed a production deploy**. That rejection
  happens at deployment creation, before any build, so it produces no build log — only an ERROR
  state. `npm run check:vercel` now catches unknown keys in a second. It is dependency-free and
  passes when offline, because it is a guard and not a gate.
- The reasoning for the rewrite shape lives here, in this ADR, because it cannot live beside the
  config it explains.
- The admin app still has **no test runner**, so this fix is covered by typecheck, lint, build and
  the deployed behaviour — not by a test. Worth changing, and not during an incident.

**What this does not include**

A service worker, a version-poll banner ("a new version is available, reload"), or a crash
reporter. The first two are worth revisiting if staff start losing in-progress form input to the
automatic reload; nothing currently suggests they do, since the crash only happens on navigation,
before a form is opened.
