# QA Report — EBC Gowns POS

**Date:** 2026-08-29 · **Scope:** the POS tablet app, its sync engine, and the Postgres rules behind them
**Verdict:** **Not yet ready to deploy.** Eight defects found and fixed, including one that could record a
customer's sale twice. Three blockers remain that no amount of code review can clear — they need a real
device and real data.

---

## 1. What was actually tested

Static review alone would have missed most of this, so the pass combined:

- **Live database scenario tests.** A discounted sale, a void, a refund, a full hire, and a hire return
  (two transactions, return events and deposit ledger in one batch) were pushed through
  `apply_mutation_batch` against the real project, then deleted and the immutability guards confirmed
  re-armed.
- **Hostile input probing** of the money parser and change calculation.
- **Adversarial code review** of every path that writes money, moves stock, or changes a status.
- **The existing suites**: 279 unit tests, typecheck across 6 packages, lint, and an Android bundle build.

Deliberately looked for the classes of bug that survive review: things that only happen under a double
tap, offline, mid-failure, or on a second device.

---

## 2. Defects found and fixed

### 2.1 CRITICAL — a sale could be committed twice

`disabled={submitting}` is React state, and state is not visible within the same tick. Two taps landing
together both passed the check and both ran, producing two `uuidv7()` transaction ids — two real sales,
recorded and reported. Nothing downstream would catch it: every retry mints a fresh id **by design**
(rule 8), so there is no duplicate-key collision to save you.

Honest note on provenance: I introduced this exposure earlier in the project when I removed auto-complete
and made "Complete sale" the committing action without carrying the existing ref guard across to it.

**Fixed** with `useSubmitGuard` — a ref that flips synchronously and releases only once the promise
settles. Verified by simulation: two same-tick calls produce exactly one commit.

### 2.2 CRITICAL — the same hole in every other submit path

No submitting component had a synchronous guard. Ranked by what a double tap actually costs:

| Path | Cost of a double tap |
|---|---|
| Hire return | **A duplicate refund — real cash out of the drawer twice** |
| Order payment | A payment recorded twice against the balance |
| Open / close shift | Duplicate shift rows, breaking reconciliation |
| Reserve for later | Stock held twice |
| New order / new customer | Duplicate records |

**Fixed** — guard applied to all seven.

### 2.3 HIGH — a committed sale could report itself as failed

`convertReservation` ran *after* the sale was written, and its failure propagated into the checkout
catch. The cashier saw *"Could not complete the sale"* for a sale that had already gone through — and
would naturally ring it up again. Combined with 2.1, that is the exact route to a double charge.

**Fixed** — conversion is now non-fatal. A stale hold lapses on its own; a duplicate sale does not.

### 2.4 MEDIUM — negative money accepted into shift reconciliation

`parseZarToCents("-20")` legitimately returns `-2000`, and most callers guard with `<= 0`. Opening a
shift and closing a shift did not. A negative float or count corrupted reconciliation silently, and the
shift is the only thing tying the drawer to takings.

**Fixed** — both reject negatives, as does the return's tendered amount.

---

## 3. Verified working (previously untested)

These paths had never once been exercised end to end. All now confirmed against the live database:

- **Discounted sale** — line-level discount reconciles against the server's totals check.
- **Void** — commits, and `transaction_state` correctly derives the original as `voided`.
- **Refund** — real money out on a zero-total transaction, as `refund.ts` intends.
- **Hire return** — deposit balance settles to zero, `qty_returned` increments via trigger.
- **Order payments** — `apply_account_payment` does reduce the balance server-side.

**Money parser** stands up to hostile input: `"R100"` → 10000, `"1,50"` → 150, and it rejects
`"100.005"`, `"1e3"`, `".5"`, `"Infinity"`, `"NaN"`, and non-Latin digits rather than coercing them.

**Stock integrity checked:** the three orphaned deductions left by the pre-ADR-012 sync failures are all
confirmed already compensated. Net stock is correct.

---

## 4. Blockers that remain — these need you, not more code

1. **Nothing has been used on a real device since the checkout rework.** Typecheck and a bundle build say
   the code is *valid*, not that the flow is *right*. Every finding above is reasoning plus database
   testing; none of it is a cashier completing a sale on the tablet.
2. **No end-to-end tests exist.** The 279 unit tests cover money, discounts, deposits, the order state
   machine and sync logic. They do not cover a screen. Nothing would catch a regression in
   `CheckoutWorkspace` wiring.
3. **Stock validation warns rather than blocks** (BRIEF §5.2 chose that deliberately) and **date-range
   rental availability does not exist** — a gown can be double-booked for the same weekend.

---

## 5. Recommended before go-live

**Must:** a real click-through on the tablet of sale, hire, return, void, refund and order — that is the
only thing that closes blocker 1.

**Should:** decide the stock-block question; add date-range rental availability before graduation season,
when double-booking actually bites.

**Consider:** end-to-end tests for the checkout wiring; delivery status lifecycle (`deliveries` has a
pending → booked → in transit → delivered pipeline that nothing manages); account statements (OQ14).

---

## 6. Standing risks worth knowing

- **Deliberate oversell.** Stock warns, never blocks. That is a documented decision, not an oversight.
- **Single device assumption.** "Last write wins" is safe only because there is one tablet (ADR-005). A
  second device would need this revisited.
- **`audit_log`, `deposit_ledger` and `account_payments` never sync down.** Correct for now — the admin
  portal reads them server-side — but the tablet cannot show a full deposit history offline.
- **One-tap card/EFT.** A mis-tap records the wrong tender method; correcting it needs a void and re-ring.
  Chosen for speed, at your request.
