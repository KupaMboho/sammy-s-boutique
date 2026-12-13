# Before the next POS build

Rewritten 2026-09-21. The tablets in the field are **0.4.1 / versionCode 5**,
running **local schema v21**. The next build is **0.6.0 / versionCode 7** and
ships **local schema v26**.

**0.5.0 was never built.** It was versioned on 2026-09-11 when expo-updates was
added, and the build never ran — so the tablets do not have expo-updates at all.
0.6.0 is the first build that can receive an over-the-air update, which means
every fix since 0.4.1 has been waiting on this install and nothing could have
been pushed out without it.

The migration path is v21 to v26 on first launch: five steps, all additive.

| Step | What it adds |
|---|---|
| v22 | `orders.discount_cents` |
| v23 | `account_payments.shift_id` |
| v24 | `lay_buy_policies` |
| v25 | `orders.collected_transaction_id` |
| v26 | `bank_accounts` |

No table rebuilds, so nothing is copied or dropped. After the migration runs,
`backfillAfterSchemaChange` clears the full-scope watermarks so the new columns
and both new tables fill from the server on the next sync — without that, rows
written server-side while the tablets were on v21 would be skipped for good.

## What this build fixes that matters on a device

- **A paid-off lay-buy could be marked collected from the tablet**, which
  released no stock hold, raised no sale and could not be undone. Lay-buys are
  unusable safely until this lands.
- Cancelling a lay-buy never returned the gowns to stock.
- A hire line could be put on a lay-buy, losing the agreement and the deposit.
- Order payments printed nothing — deposits, instalments and collection now
  produce a slip or a receipt.
- Quotations and invoices carry the branch's banking details.

## After installing

- Confirm the version on the tablet reads 0.6.0.
- Let it sync once on a connection before trading, so the backfill completes.
- Check a quotation prints banking details for that branch.
---

## 1. Fixed in code, waiting on the rebuild

### Crashes and hangs

| What | Symptom on the current APK |
|---|---|
| `audit_log` missing `before_value` / `after_value` locally (v19) | **A discounted sale crashes**: "table audit_log has no column named after_value". Nothing commits. The discount path has never worked on a device since it shipped. Ten other columns were missing on the same class of check and went in with it. |
| **Orders tab jammed and would not scroll** | Diagnosed since the last checklist, and it was not the network. `NewOrderModal` nested a `maxHeight: 520` ScrollView directly inside the shared dialog's own ScrollView — two vertical scrollers competing for one gesture, and on Android that deadlocks. The shared dialog also could not scroll at all: a no-op Pressable wrapped the ScrollView and claimed the touch responder, and the ScrollView had no `flexShrink`, so it measured at full content height while the card clamped. Both fixed; there is now exactly one scroll region per screen, asserted by a test. |
| No timeout on any network request | **The app hangs.** A hung request never settles, so the sync guard is never released and syncing stops for good. Every request now has a 30-second deadline. |
| Sync ground through every table on a dead connection | A weak connection cost 30s × 30 tables with the guard held. Stops after three consecutive failures and resumes where it left off. |
| Device password not trimmed | A trailing space from the Android keyboard is invisible in a masked field and reads as "Invalid login credentials". |

### Money

| What | Symptom on the current APK |
|---|---|
| Group prices never applied at the till | Every graduate of the twelve group-priced institutions was charged the **walk-in price**. |
| Clearing the customer left their prices | Pick a Wits graduate, prices drop, clear the customer — **the walk-in was charged the Wits price**. |
| Quantity breaks never fired | A school ordering forty pre-school gowns paid the single-gown rate. |
| Made-to-order lines moved stock | Blocked on the tablet *and* by a server trigger. |

### New at the counter

- **Exchange**: return the old item, sell the new, settle the difference. Built
  as a refund plus a sale so stock and the drawer both stay honest.
- **Other charge**: a variant-less line for something the catalogue does not
  sell. Positive amounts only — money back goes through Refund.
- Branch logo heads receipts, quotations and invoices, embedded as a data URI
  so it prints with the network off. All four branches now have one.
- Institution picker grouped by type, recently used pinned, and an "Other" box
  that creates a reviewable record rather than a loose string.
- Faculty picker with the colour snapshotted onto the line.
- Sale lines record which institution and faculty they were for.
- Hood style and trim on labels; cart shows the bulk break and what it saves;
  checkout names the price list that won.

### Screens and layout — all new since the last checklist, none seen on a device

- **Sixteen dialogs are now full screens.** Anything that is work — HireReturn,
  the pickers, the detail views, CloseShiftScreen — instead of an 80%-tall box.
  Six genuine questions stay as dialogs.
- **The app no longer draws under the notification bar.** `app/index.tsx` was
  importing `SafeAreaView` from `react-native`, which is iOS-only and does
  nothing on Android, and `SafeAreaProvider` was never mounted.
- **Filter rows collapsed into dropdowns.** Returns spent three rows of chips
  and ~200px before the search box.
- Cart actions two-per-row: "Reserve for later" was wrapping inside its button.
- Spacing and tap targets now come from the token scale, not literals.

> **This is a lot of unverified UI in one build.** It typechecks, lints,
> bundles and passes 552 tests, but layout, gesture and scroll behaviour cannot
> be verified off a device. Walk the main paths deliberately — see §5.

---

## 2. Server-side work that is NOT in the APK

These are pushed to `main` but **not applied to production**. The APK does not
carry them and does not depend on them.

| What | Command |
|---|---|
| Two migrations: staff-role required to read the shared catalogue; `stores.logo_data_uri` constrained | `supabase db push` |
| `provision-account` still answers `Access-Control-Allow-Origin: *` | `supabase functions deploy provision-account` |
| Public signup still enabled (OQ35) — anyone with the anon key can register | Supabase dashboard → Authentication → Sign In / Providers |

The first is the one that matters: until it runs, a self-registered account can
read the whole catalogue, the price lists and the institution list.

---

## 3. Not a code problem — configuration

### Branches that cannot trade

| Branch | Approvers with a PIN | Hire policy | Stocked lines | Logo |
|---|---|---|---|---|
| EBC GOWNS FLORIDA | 3 | yes | 59 | yes |
| THE GOWN FACTORY | 1 | **none** | **1** | yes |
| THE GOWN CENTRE | **0** | **none** | **0** | yes |
| THE GOWN LINK | **0** | **none** | **0** | yes |

- **No approver with a PIN** means no void, no refund, no discount, no stock
  adjustment, and **no closing a till that does not balance**. Two branches.
- **No hire policy** means hires are refused at that branch. Correct — the
  deposit and late fee must never be guessed — but it stops the counter. Three
  branches.
- **No stock** means the sell screen shows everything as unavailable.

### Catalogue gaps

- **6 active variants have no price at all**, priced only through a group list.
  Correct by design, but a walk-in with no institution sees nothing to charge.
- **60 active variants have no replacement value**, so a lost hire cannot be
  charged for. The supplier sheets do not carry them.

### Leftovers

- **5 open shifts**, all empty, restored to repair a foreign key that was
  blocking sales from syncing. Safe to close once the tablet's queue has
  drained; nothing references them.

---

## 4. Open questions on record

`OQ3, OQ10, OQ24, OQ25, OQ27, OQ28, OQ30, OQ32, OQ33, OQ34, OQ35` — see
`docs/OPEN_QUESTIONS.md`.

Worth settling before trading properly:

- **OQ34 — is stock tracked per size?** Deciding after a stock count means
  counting again.
- **OQ33 — are hire garments a separate fleet from sale stock?** If they are the
  same physical gowns, counting them in two bins doubles the apparent stock.
- **OQ35 — should public signup stay on?** Not blocking once §2's migration is
  applied.

---

## 5. Recommended order

1. **`supabase db push`** — apply the two migrations before the tablet syncs
   against production. Neither changes anything the APK reads, but the RLS one
   should be live regardless.
2. **Build and install.** v13 → v20 applies on first launch.
3. **Check a group price first.** Put a Group A institution's customer on a
   diploma hood and confirm R280.00 polyester rather than the variant price.
   That exercises the one money fix that could never be verified without a
   tablet.
4. **Walk the changed screens**, because none of §1's layout work has been seen
   running:
   - Sell → cart → checkout → payment → receipt.
   - **Orders**: open it, scroll the list, open an order, start a new one and
     scroll the form. This is the reported jam.
   - **Returns / Reserved / Parked**: open each, use the filter dropdowns.
   - Confirm nothing sits under the notification bar, in both orientations.
   - Stock in and Stock out.
5. Set PINs for an approver at each branch.
6. Hire policy per branch.
7. Stock count per branch.
8. Retry anything sitting in the failed-sync list.
9. Deploy the edge function and turn off public signup (§2).

---

## 6. If something is wrong on the tablet

- **A screen will not scroll** — note whether it is a full screen or a centred
  dialog, and whether the keyboard was open. The fix touched both paths.
- **Content under the status bar** — note the screen and the orientation.
- **Sync stuck on "Syncing"** — that is the network-timeout class; note it,
  since it distinguishes a hung request from a local-database problem.
- The failed-mutations list in the app is the first place to look for anything
  that did not reach the server.
