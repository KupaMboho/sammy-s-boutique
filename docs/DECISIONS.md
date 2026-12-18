# Architectural Decisions — Sammy's Boutique POS

Short ADRs: context → decision → consequences. Append new ones; supersede rather than rewrite.
EBC Gowns ADRs referenced as "EBC ADR-n" live in the baseline commit `8bc0175`.

---

## ADR-001: Offline sync is a hand-rolled outbox, not a sync framework

**Context.** Unreliable connectivity; selling must never depend on the network. Inherited from EBC
ADR-001, where it worked because nearly every table is append-only.

**Decision.** Keep `packages/sync`: SQLite is the source of truth on the device; every write goes to the
table and `_outbox` in one transaction; a worker pushes with exponential backoff and pulls by per-table
watermark. No PowerSync / ElectricSQL / WatermelonDB.

**Consequences.** No subscription. We own retry and conflict logic and must test it (Phase 5). Rules for
two devices are in ADR-004.

## ADR-002: Fork the EBC Gowns POS as the baseline

**Context.** The brief asks to reuse the gown POS stack and conventions.

**Decision.** Fork it, rename the workspace to `@sammys/*`, keep generic modules (money, CSV, HTML
guards, PIN hashing, sync engine, design-token approach, migration pattern, CI) and delete everything
gown-specific (hire, deposits, institutions, branches, transfers, orders, reservations, shifts, staff
roles, the web admin portal, ESC/POS, 40+ migrations). EBC's EAS project id and OTA URL were removed so
no build from this repo can reach EBC's app.

**Consequences.** Proven patterns, but deleted EBC code (cart, receipts, refunds) is only in git history
(`8bc0175`) and is re-derived against Sammy's model in Phase 1 rather than copied wholesale.

## ADR-003: Expo SDK 58, React Native StyleSheet instead of NativeWind

**Context.** EBC was on SDK 52 (late 2024). Upgrading later costs more than starting current. NativeWind
needed a pinned Reanimated override and custom Metro config in EBC.

**Decision.** Start on SDK 58 (RN 0.88, React 19.3, TS 6). Style with `StyleSheet` + `@sammys/ui`
tokens. No NativeWind, no Reanimated, no Metro config file (SDK 58 handles the pnpm monorepo).

**Consequences.** Fewer moving parts; `expo-doctor` passes 20/20. Styles are slightly more verbose than
Tailwind classes. Dependencies are pinned to SDK 58's `bundledNativeModules.json`.

## ADR-004: Two devices: conflict rule per table

**Context.** EBC assumed one tablet, so last-write-wins was safe everywhere. Sammy has a phone and a
tablet that may both be offline.

**Decision.** `TABLE_CONFLICT_RULE` in `packages/sync/src/types.ts`:

- **insert-only** for ledgers (stock movements, payments, sale/purchase/refund lines, fx rates, cash-ups):
  `on conflict (id) do nothing`, so both devices' rows union.
- **last-write-wins on `updated_at`** for reference rows (products, customers, suppliers, settings,
  categories, price rules, expenses); losing side logged in `_sync_conflicts`.
- **forward status only** for sale and purchase headers (a void can't be undone by a stale device).

Receipt numbers are `<device prefix>-<seq>` (P = phone, T = tablet), unique without a server sequence.

## ADR-005: Money and FX as integers

**Decision.** All money is integer cents. The ZAR→USD rate is `zar_per_usd_e4` (ZAR per USD × 10 000).
Conversions round half away from zero in `packages/core/src/fx.ts`, so a purchase void converts to the
exact negative of the purchase. Placeholder rate 18.00 until Sammy sets hers.

## ADR-006: Seed catalogue, flagged for review, with deterministic ids

**Context.** EBC forbade seed data. Sammy's brief supplies a catalogue whose costs and pack sizes come
from a handwritten list. Both devices import it on first run.

**Decision.** `packages/core/seed/products.csv` is the only seeded data, imported once per device
(never in a migration). Every product is `needs_review`; unknown sell prices stay `null` (not sellable);
unknown pack sizes import as 1 with a note. Seed rows get UUIDv5 ids from their natural key, so the
phone's and tablet's imports merge on sync instead of duplicating. The CSV is mirrored into a generated
`products.ts` (Metro can't import CSV); a test fails on drift.

**Consequences.** A banner shows on Sell and Stock until every product is confirmed.

## ADR-007: Selling offline never blocks on stock

**Decision.** If both devices sell the last unit offline, both sales stand. Stock goes negative and the
product shows a recount badge. Approved by the client (2026-12-13).

**Consequences.** No sale is ever lost to a sync race; Sammy recounts occasionally.

## ADR-008: Vercel hosts a static install page only

**Decision.** `apps/web` is a single static HTML page (APK link + install steps), built by copying files;
no framework, no sign-in, no data. A web dashboard may come later as its own decision. Approved
2026-12-13.

## ADR-009: App lock

**Decision.** 4-digit PIN, bcrypt cost 8 (EBC ADR-013's measured trade-off), hash and attempt counter in
SecureStore (Keystore). Escalating lockout after 5 wrong tries (30 s, 1 min, 5 min). Optional
fingerprint/face via `expo-local-authentication` with device-passcode fallback disabled, so the app's
lockout always applies. Locks on cold start and after 60 s in the background. The lock is an overlay, so
a half-built cart survives it.

## ADR-010: No Bluetooth printing in v1

**Decision.** `react-native-bluetooth-classic` and ESC/POS are removed (client approved 2026-12-13).
Receipts are PDF (expo-print) and text, shared to WhatsApp. When a printer is added, it goes behind a
small transport interface beside the share options, without touching the sale flow.

## ADR-011: Weighted average cost is derived, not synced

**Context.** If each device stored and synced a running average, two devices receiving stock offline
would overwrite each other's average.

**Decision.** WAC is computed in `packages/core` from inbound movements (opening, purchase) in
`occurred_at` order. `products.avg_cost_usd_cents` is a local cache recomputed after each receipt. Sale
lines snapshot the cost at sale time (rule 3), so later recomputation never changes past profit.

## ADR-012: Sale-line cost has a recorded source

**Context.** Rule 3 says every sale line snapshots its cost. On day one most products have no counted or
received stock, so there is no weighted average yet, and some have no supplier cost at all (OQ1, OQ4).
Snapshotting 0 would overstate profit; refusing the sale would break rule 9.

**Decision.** Migration v2 adds `sale_lines.cost_source`: `average` (WAC from the ledger), `list_estimate`
(supplier list cost per unit in ZAR at the default rate), or `unknown` (cost 0). The sale goes through in
every case. The Phase 3 dashboard reports how much of the period's profit rests on estimates or unknown
costs.

**Consequences.** Doing the opening count with costs on day one turns estimates into averages. The
column must be mirrored in the Supabase baseline (Phase 5).

## ADR-013: How discounts, refunds and voids are stored

**Decision.**

- Order on a line: multi-buy (automatic), then the line discount, then a share of the whole-sale
  discount allocated by value (largest remainder, to the cent). `sale_lines.line_total_cents` includes
  that share; the share itself is derived (gross − multi-buy − line discount − line total), not stored.
  `sales.subtotal_cents` is the price after multi-buy deals.
- A refund of `k` units returns `round(line_total × (refunded + k) / sold) − round(line_total ×
refunded / sold)`, so refunding a line in pieces always adds up to exactly what was paid for it.
- Void reverses each payment method with a negative `kind = 'refund'` payment and returns every unit
  with a `void` movement. Only an unrefunded sale can be voided. Refunds write `refunds`, `refund_lines`,
  one negative payment in the method Sammy picks, and `refund` movements only if the goods are
  resaleable. Status moves forward only: `completed → partially_refunded → refunded`, or `completed →
voided`.
- Cash change is stored on the cash payment row (`tendered_cents`, `change_cents`); `amount_cents` is
  what the sale kept. Only cash gives change.

**Consequences.** Every money column reconciles: Σ line totals = sale total; Σ payments = 0 after a full
refund or void. The opening count is once per product; later corrections are Phase 2 adjustments.

## ADR-014: How purchases enter the ledger

**Context.** Phase 2 receives stock bought in ZAR and turns it into a USD cost per unit for the weighted
average (ADR-011). Several small calls had to be made on the way.

**Decision.**

- **Landed cost per unit** = `round((goods + extra costs) × 10 000 / (units × zar_per_usd_e4))` USD cents,
  in `packages/core/src/purchase.ts`. Every purchase stores the rate it used (rule 2), pre-filled from the
  default rate and editable per purchase.
- **Extra costs** (transport, bank fees) are split across lines by goods value with largest-remainder
  rounding, and are **not capped** at a line's value: R60 transport on R30 of goods is real cost.
  Discounts keep the capped allocator.
- **Costs are entered per unit in ZAR.** Packs × pack size + loose units gives the quantity.
- **Purchase movements are dated when she records them**, not the invoice date. The invoice date is kept
  on the purchase. Back-dating movements would rewrite the average behind sales already made.
- **The latest invoice updates the product's list cost and pack size** when they differ, so estimates for
  products with no average yet follow the real price.
- **Voiding a purchase** writes `purchase_void` movements that leave at the purchase's own landed cost,
  so the average returns to what it would have been without it. Every other outbound movement leaves at
  the current average.
- **Restock suggestion:** a product is low when on hand ≤ its reorder level (or the shop default,
  `settings.low_stock_default`, 3). Suggested packs = the smallest whole number of packs that lifts stock
  above the level, at least one. It is a floor for Sammy to adjust, not a forecast.
- **Adjustments** (recount, damaged, expired, used myself) need a reason and never edit stock directly.

**Consequences.** Hand-checked acceptance case: 2 packs × 12 at R15 + R60 transport at 18.00 →
R420 / 24 units / 18 = 97c per unit. A voided purchase after sales slightly shifts later costs, which is
accepted for a one-person shop.

## ADR-015: How the dashboard counts

**Context.** Phase 3 turns the ledger into numbers Sammy acts on. The rules must be fixed and tested, or
the same month gives different answers on different screens.

**Decision.** All maths is in `packages/core/src/reports.ts`; the app only loads rows. Checked against a
hand-worked month (`packages/core/test/fixtures/month.ts`) and against the real sale, void and refund
writers.

- **Days are Harare dates** (`harareDate`). A sale at 00:30 on the 1st belongs to the 1st, though it is
  stored on the previous UTC day. Periods end today (week = Monday to today).
- **A sale counts** unless it is voided, cancelled or an open lay-by. A lay-by counts on its hand-over day (ADR-016).
- **A refund counts when it is given**, even for a sale from an earlier month. That month's numbers never
  change after the fact.
- **Revenue** = sales total − refunds. **Cost of goods** = the cost snapshot on each line; a refund
  takes its cost back out only if the goods went back into stock. An unsaleable return stays a cost.
- **Net profit** = gross profit − expenses − stock written off. Write-offs are damaged, expired, used and
  recount movements at the cost stored on the movement; a recount that finds stock reduces the loss.
- **Estimated costs are disclosed.** The dashboard and PDF say how many items used the supplier list
  price or had no cost (ADR-012).
- **Payment mix** nets refunds and void reversals per method, so it adds up to revenue for cash sales.
- **Slow movers**: stock on hand not sold in the last 30/60/90 days, valued at average cost, as of today.
- **Cash-up**: expected = cash payments (already net of change) − cash refunds that Harare day. No float.
  One cash-up per day; counting again replaces it.
- **CSV export is shared as `.csv` files** (written to the cache folder with `expo-file-system`,
  approved under OQ13). Text cells are made formula-safe; amounts stay plain numbers.

**Consequences.** Every figure is reproducible from the CSV exports. A margin is in basis points and
formatted at the edge. Data is loaded per period with a coarse UTC window, which is enough for a
one-person shop's volume.

## ADR-016: Lay-bys, credit and balances

**Context.** Phase 4 lets customers pay over time. The plan reuses `sales` and `payments` (§3) and asks
that a lay-by reduce _available_ stock but not _on hand_.

**Decision.**

- **One sale row** with `kind = 'layby' | 'credit'`. A lay-by is `open` until handed over (`completed`)
  or `cancelled`; a credit sale is `completed` at once, because the goods leave. Migration v3 adds
  `sales.closed_at` (hand-over or cancel time). Lay-by and credit need a customer; a due date is optional.
- **Balance is derived:** total − refunds − Σ payments (deposits and part-payments; a refund paid out is a
  negative payment). Never stored. Payments may not exceed the balance (overpayment guard). Part-payments
  record what Sammy kept; they give no change.
- **Stock:** opening a lay-by writes `layby_reserve` (−qty). On hand ignores reservation movements;
  reserved = −Σ of them; available = on hand − reserved. All on-hand SQL goes through
  `lib/stock/sql.ts` so every screen agrees with core `stockOnHand`. Reservations never touch the
  average cost. Hand-over writes `layby_release` (+qty) and `sale` (−qty); cancel writes `layby_release`.
  Low-stock badges and the restock list use available stock.
- **Cost** is snapshotted on the lines when the lay-by is opened (rule 3); the `sale` movements at
  hand-over carry that cost.
- **Reports:** a lay-by counts as a sale on its `closed_at` day, not when opened. Deposits show in the
  payment mix and cash-up when received (they are cash in hand). On cancel, Sammy chooses how much to give
  back (OQ15); what she keeps counts as income that day, with no cost of goods.
- **Refunds on credit sales** come off what the customer owes first; only an overpaid remainder is handed
  back (`refundPayout`). On an ordinary paid sale that is the whole refund, so nothing changed there.
- **A customer payment** is spread over their open lay-bys and credit sales, oldest first.

**Consequences.** The "who owes what" total equals the sum of open balances by construction (tested).
`closed_at` must be mirrored in the Supabase schema in Phase 5.

## ADR-017: Sync with Supabase

**Context.** Phase 5 adds the backup and a second device (PLAN.md §4). The engine from EBC pushed one
row per request and pulled by a device-side timestamp; Sammy has two devices and pays for mobile data.

**Decision.**

- **No Supabase client library.** The app makes five HTTPS calls (password sign-in, token refresh, and
  three database functions), written in `packages/sync/src/supabase.ts` with `fetch` injected for tests.
  No new dependency; the session lives in SecureStore and the password is never stored.
- **Push** goes through `sync_push(mutations)`: up to 100 queued changes per request, applied in order,
  each succeeding or failing on its own. A change waits while an earlier change to the same row is
  waiting or stuck, so a row's edits always arrive in order.
- **Conflict rules live in Postgres triggers**, not in the app: ledgers refuse updates; reference rows
  are last-write-wins on `updated_at`; `sales` and `purchases` only move forward
  (open → completed → part refunded → refunded, or voided / cancelled). A refused stale edit re-stamps
  the row, so the device that sent it pulls back the winning version.
- **Pull** goes through `sync_pull(table, cursor)`, oldest first, in pages of 500. The cursor is the
  server's `server_updated_at` plus the row id, never the device clock. `server_updated_at` uses
  `clock_timestamp()`, so rows written in one request still have distinct stamps. Rows stamped in the
  last 15 seconds wait for the next pull, so a row committed late (requests can take up to 8 seconds)
  is never skipped. `sync_changed_tables` answers "anything new?" in one request, so a quiet sync costs
  one small call, not 17.
- **Applying a pulled row** never overwrites a row this device has unsent changes to; the push settles
  it and the next pull brings the winner. The average-cost cache is never taken from the server; the
  device recomputes it from its own ledger (ADR-011).
- **No foreign keys and no unique receipt numbers on the server**, and (migration v4) none on the
  device either. Rows arrive in any order, and nothing must ever be refused into the backup. A
  reinstalled phone restarts at P-0001 until its old sales come back; after that, `nextReceiptSeq` moves
  it past them. A repeat is possible only if it sells before signing in again.
- **One account for the business.** Every row has `owner_id` (default `auth.uid()`); RLS limits every
  table to its owner, and the API has no delete. A test (`serverSchema.test.ts`) checks the migration
  against the device schema column by column, checks RLS and the conflict rules, and checks that every
  timestamp and boolean is converted on pull.
- **When it runs:** on start, on sign-in, on returning to the app, within 30 seconds of a change, and
  every 5 minutes while open. "Back up now" forces it. "Last backed up" changes only after a complete
  cycle. A change refused 10 times is shown on the Backup screen with the server's reason, and can be
  retried; nothing is ever deleted from the queue unsent.

**Consequences.** Free tier is enough (a year of Sammy's sales is a few MB). Known limits: two devices
voiding and refunding the same sale while both offline both land (the void wins the status; the
refund's rows still count), and a lost race on a price edit is silent. Both are rare for one person.
Product photos (Storage) are not in this phase: picking photos needs `expo-image-picker` (OQ16).

## ADR-018: Staff roles and the admin website

**Context.** The owner asked (2026-12-15) for an admin website like EBC's, to follow sales and
analytics and to control the POS, with separate logins for an owner, a manager and a supervisor. The
phone and the tablet get roles too. Until now every row belonged to one Supabase login (ADR-017).

**Decision.**

- **One business, many people.** The business id stays the owner's user id (`owner_id`). A synced
  `staff` table lists the people: name, role (`owner`, `manager`, `supervisor`), optional email, and
  `user_id` once they have a website login. The owner's row has a fixed id on every device
  (`OWNER_STAFF_ID`, the same as `seedId("staff", "owner")`), so copies merge.
- **One permission table** in `packages/core/src/permissions.ts` (`can(role, permission)`), used by
  the phone, the tablet and the website. Approved: everyone sees the dashboard and sales, counts stock
  and looks after customers; owner and manager also see costs and profit and handle products,
  purchases, expenses and reports; only the owner changes settings, the exchange rate and staff. Items
  not in the approved matrix (void, refund, cancel lay-by, discounts, opening counts, cash-up) have a
  cautious default and are OQ19.
- **The server enforces roles for website logins.** `private.my_business()` and `private.my_role()`
  (security definer, not callable through the API) read the caller's staff row; every table's
  row-level security uses them, per table and per action. A login whose staff row is switched off sees
  nothing at once. A login with no staff row is the owner of its own business, which is how the
  existing account keeps working.
- **Every row records who wrote it** (`staff_id`), alongside `device_id`.
- **The website writes through `sync_push`**, the door the devices use, as device `web`. The
  conflict rules (insert-only ledgers, last-write-wins, forward-only status) therefore apply to it
  too, and the devices pick its changes up on their next pull. It never writes the average-cost
  cache. Voids, refunds, sales and purchases stay on the devices in v1; the website edits products,
  prices and multi-buys, counts and write-offs, customers, expenses, settings, the exchange rate and
  staff.
- **Report numbers come from core.** The website fetches rows, converts them to the device's shape
  (`fromRemoteRow`) and passes them to the same `buildReport` the phone uses
  (`reportInputFromRows`, with a parity test against the phone's SQL).
- **Staff logins without email.** Supabase's built-in mailer only delivers to the project's own team;
  a mail service would be a new paid dependency. The owner gives a login from the Staff page with a
  starting password (Edge Function `staff-login`, owner only, using the secret key on the server); the
  person changes it under "My password".
- **Phone and tablet.** The device stays signed in to Supabase as the owner. People switch locally:
  pick your name, enter your own PIN (bcrypt in SecureStore, per device, never synced). The app hides
  what the role may not do.
- **Website stack** (approved 2026-12-15): Vite, React, TanStack Router and Query, Tailwind, Radix
  Dialog, Recharts, supabase-js; and for the warm look (approved 2026-12-15) lucide-react icons and
  Playfair Display headings, self-hosted through @fontsource so no font loads from Google. Colours come
  from `@sammys/ui` at start-up (`admin` holds the sidebar and page tints), so there is one palette.
  Hosted as its own Vercel project (`apps/admin`); the install page stays in `apps/web`.

**Consequences.** The server cannot tell a supervisor from the owner on a phone, because the phone
pushes as the owner: a supervisor's limits on the devices are enforced by the app, not by the
server. That is acceptable for staff the owner trusts with her phone; a supervisor with their own
device would need their own login on it (later). Vercel's free Hobby plan is for non-commercial use;
if that becomes a problem, Cloudflare Pages hosts the same files for free. The website shows only what
has synced: sales made offline appear when the device next backs up.

## ADR-019: Security hardening after the December 2026 review

**Context.** A review of the website, the app and the hosted project (2026-12-19) found sign-ups
still open on the hosted project (the `enable_signup = false` in `config.toml` had never been
pushed), no browser security headers on the website, a 6-character password minimum, a PIN lockout
capped at 5 minutes, app data included in Android cloud backups, and a staff-login password reset
that trusted whichever login a staff row pointed at.

**Decision.**
- **Auth settings** (`supabase/config.toml`, pushed with `config push`): sign-ups off; passwords at
  least 8 characters with letters and digits. The rest of the file now matches the hosted project
  (site URL, email confirmations, TOTP enabled), so a push never weakens a setting made in the
  dashboard. Preview with `supabase config diff` before every push.
- **One password rule** in core (`passwordProblem`), used by every website password form and
  repeated in the `staff-login` function, so people see the rule before the server refuses.
- **Website headers** (`apps/admin/vercel.json`): a Content-Security-Policy allowing only the site's
  own scripts and the Supabase API, `frame-ancestors 'none'` and `X-Frame-Options: DENY`, `nosniff`,
  a strict referrer policy and a Permissions-Policy. Styles allow `'unsafe-inline'` because printed
  receipts and reports use inline `<style>` in a srcdoc frame.
- **`staff-login`** stamps the logins it creates with `app_metadata.business_id` (not user-editable)
  and resets a password only for a login stamped with the caller's business.
- **PIN lockout** grows 30 s, 1 min, 5 min, 15 min, then 1 hour per wrong try (was capped at 5 min).
- **Android backup off** (`allowBackup: false`): Supabase sync is the backup; the local database no
  longer goes to Google Drive.

**Consequences.** Existing passwords keep working; the new rule applies when one is set. Supervisors
can still read cost columns through the API (products, sale lines, stock movements) and the phone
still acts as the owner on the server; both wait for the supervisor permissions (OQ19) and per-person
PINs (ADR-018 stage 3). Screenshot blocking would need `expo-screen-capture` (not added).

## ADR-020: Two-step sign-in (authenticator codes), enforced by the server

**Context.** The owner's login controls the whole business, and passwords leak. Supabase Auth's
authenticator-app codes (TOTP) are free. A code screen on the website alone would protect nothing:
the same password works against the API directly. The phone also signs in as the owner.

**Decision** (approved 2026-12-19: full scope, optional for everyone).
- **Server:** a restrictive policy on every synced table (`…_mfa_enforcement.sql`) refuses any
  session below `aal2` for a person who has a verified authenticator. People without one are
  unaffected. The check is `private.mfa_satisfied()`, a security-definer helper because API roles
  cannot read `auth.mfa_factors`; it only looks at the caller's own factors.
- **Website:** turn it on or off under "My sign-in" (QR code plus a typed key, confirmed by the
  first code); after the password, a code screen comes before anything else. The owner sees a
  reminder on the dashboard until it is on. Turning it off needs a session that gave a code.
- **Phone:** the backup sign-in asks for the code when the account has one (`signInStep` then
  `verifyTotpCode` in `@sammys/sync`, plain HTTPS as before). The code is asked once per sign-in, not
  at every unlock; the PIN still guards the app. A saved login is refreshed at start-up, and a
  refresh that comes back password-only for an account with codes on signs the device out with a
  plain message, instead of leaving backups failing quietly.

**Consequences.** Devices on app 0.1.1 or older cannot give a code: if the owner turns codes on
first, their backups stop until updated. The website and the reminder say to update to 0.1.2 first.
A lost authenticator is recovered by the Supabase dashboard (Authentication → the user → remove the
factor); there are no recovery codes in v1.

## ADR-021: Product pictures

**Context.** Sammy asked for a picture on each item card. Photos are taken on the phone and should
also be manageable from the website; both devices must show the same picture, offline too. Rows sync
as JSON, which is no place for image bytes.

**Decision** (approved 2026-12-19: phone and website, Supabase Storage, coloured initial tile).
- **Name, not bytes, in the row.** `products.image_id` holds `<uuid>.jpg` and syncs like any column
  (device schema v6; server check constraint). A new photo always gets a new name, so a picture never
  changes once written: no overwrite, no cache busting, no conflict beyond the row's usual
  last-write-wins.
- **Bytes in a private Storage bucket** `product-images`, one folder per business
  (`<business id>/<name>`), 1 MB cap, JPEG/PNG/WebP only. Read: anyone in the business (with the
  two-step check of ADR-020). Add: owner and manager, the same people who may edit products. No
  update or delete through the API. Old pictures stay (about 60 KB each); tidy-up later if needed.
- **Small pictures.** Both the phone and the website crop square and shrink to a 600 px JPEG before
  upload.
- **Phone.** `expo-image-picker` (camera or gallery, square crop) and `expo-image-manipulator`
  (resize), both Expo SDK modules (approved). Files live in the app's documents folder. A new photo
  is queued in the local-only `_image_uploads` table; after each sync, queued pictures upload and
  pictures the products use but the phone lacks download (20 per cycle). Failures wait for the next
  sync. Old phones ignore the new column (pulled rows keep only local columns).
- **Website.** Upload from the product dialog; thumbnails through one-hour signed links. The CSP
  allows images from the Supabase project.
- **No picture** shows the product's first letter on one of five soft colours picked from its name
  (`initialTile` in `@sammys/ui`, contrast-tested), the same on both.

**Consequences.** A photo taken offline shows on the phone at once and reaches the website after the
next backup; until then the website shows the tile and says so. Removing a picture clears the row
but keeps the file. Supervisors and cashiers see pictures but cannot add them.
