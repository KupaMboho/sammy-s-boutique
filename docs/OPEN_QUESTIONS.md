# Open Questions — EBC Gowns POS

Per `CLAUDE.md` rule 2: nothing here gets a plausible-looking default silently. Each item either blocks a
phase outright or ships as an explicit "not configured" state until answered. Answers received 2026-08-26.

---

## STILL OPEN — blocking

| # | Question | Blocks | Status |
|---|---|---|---|
| **OQ32** | **(d) "Doctoral gown with gold trimming — R650.00 / R700.00" on the group B sheet.** It sits between "Masters hood, silver trimming" (R500.00) and "Doctoral gown" (R2 000.00). A doctoral gown at R650.00 next to the same gown at R2 000.00 contradicts itself; read as a doctoral *hood* with gold trimming it fits its neighbours exactly. **Left out of the catalogue entirely** rather than guessed — loading it as a gown would let a R2 000.00 garment leave the shop for R650.00. Parts (a), (b) and (c) were answered 2026-09-02 and are in RESOLVED. | Blocks one catalogue row. Nothing else. | **OPEN — one row** |
| **OQ33** | **Are hire garments a separate fleet from sale stock?** The hire sheet prices "Gown only" at R250.00 flat, with no fabric or academic level. Putting that on the sale variants would assert that a R2 900.00 cashmere doctoral gown hires for R250.00, so hire is modelled as its own six variants in a `Hire` category, at the grain the sheet actually uses. That assumes EBC keeps a hire fleet apart from sale stock — normal in this trade, but not confirmed. If the same physical garments are both sold and hired, the hire variants merge into the sale ones and the hire prices need a level breakdown. | Affects stock counts: a shared garment counted in two bins would double the apparent stock. | **OPEN — new, raised by catalogue loading** |
| **OQ34** | **Does stock need to be tracked per size?** The supplier sheets price by garment and fabric only — a polyester degree gown is R800.00 in every size — so the 50 loaded variants have no size, and stock is one bin per garment rather than one per size. Faithful to the sheets, and almost certainly not how the shelves work. Splitting into sized variants changes no price; it changes what a stock count counts. Needs deciding **before the first stock count**, because re-splitting afterwards means recounting. | Blocks a meaningful stock count. Does not block selling. | **OPEN — new, decide before stock take** |
| **OQ35** | **Should public signup stay enabled on the auth server?** The project currently has `disable_signup: false`, so anyone holding the anon key — which is public by design, shipped inside the APK and the admin bundle — can register an account. A self-registered account carries no role and no branch, so it can write nothing; until migration `20260910160000` it could nonetheless **read** the whole catalogue, the price lists, the institution client list and the branch list. That migration closes the read. Signup itself is a dashboard/project setting this repo cannot change, and no flow in either app needs it: managers are invited and devices are provisioned, both through the service-role edge function, which is unaffected by the toggle. Recommend turning it off. | Not blocking — the disclosure is already closed in the database. Leaving signup on lets strangers mint accounts against the production auth server. | **OPEN — raised by the pre-production security pass, 2026-09-10** |
| **OQ30** | **Which price group do UKZN, UNIVEN and NMU belong to?** The supplier sheet heads a column "KZN / UV / NMV", which reads as those three institutions sharing one price. Reading a three-letter abbreviation as an institution is a guess, and "NMV" matches no institution exactly (NMU, Nelson Mandela University, is the near match). All three are seeded **ungrouped**, each carrying a note saying the membership is unconfirmed, so they price as individuals until you confirm. 16 of 40 institutions are ungrouped for the same reason — no evidence they share a price with anything. | Nothing blocks. Affects which institutions share a price list once pricing is loaded. | **OPEN — new, raised by Phase 1 seeding** |
| **OQ28** | **When stock goes missing between branches, whose problem is it?** A transfer records what was sent and what was counted in, so a shortfall is visible on the transfer itself. What is not decided: whether it should raise an exception for the owner, at what size it stops being rounding and starts being a loss, and which branch carries it. Currently recorded and shown, never escalated. | Nothing blocks. Affects whether in-transit losses get noticed. | **OPEN — new, raised by ADR-017** |
| **OQ25** | **Automated server-sent email receipts, or cashier-picked share sheet?** v1 (ADR-009) generates a PDF and lets the cashier tap "share → Gmail/WhatsApp/etc." — zero infra cost, no provider to pick. A fully automated flow ("system emails the receipt to the customer's stored address with no cashier action") is a different, real decision: it needs a transactional email provider chosen and budgeted (ties to OQ6), plus deliverability/bounce handling. Not built until you say you want it. | Nothing blocks — v1 ships with the share-sheet approach either way. | **OPEN — not urgent** |
| **OQ27** | **Should a "no sale" (drawer opened with no transaction) count as an exception?** In retail loss prevention it usually does — repeated no-sales are a classic signal, and the POS already prompts for a reason, which only pays off if someone reviews them. But BRIEF §9 enumerates the exceptions report as "oversells, variances, voids, overrides", and a no-sale is none of those, so counting it would be me inventing the rule. **Currently excluded** from both the dashboard "Exceptions today" tile and the exceptions report — meaning no screen surfaces them today, though every one is recorded in `audit_log` with its reason and is queryable. Say the word and it becomes its own category in the report. | Nothing blocks. Affects whether drawer-opens get reviewed. | **OPEN — new, raised by implementation** |
| **OQ10** | Damage/loss fee tiers. The answer given ("damaged, lost, tiered etc, you know it") is not a rule I can implement — I'd be inventing the percentages, which Hard Rule 2 forbids. **Resolution taken:** damage tiers are an admin-configurable table with **no default rows**. A return flagged damaged shows "damage fee policy not configured — set it in Settings" and blocks fee capture until a manager configures tiers. You define them once in the admin portal; I don't guess them in a migration. Still need from you: how many tiers, their labels, and whether each is a fixed cents amount or a % of the deposit / of the replacement value. | Phase 4 return flow is usable but incomplete until configured. | **OPEN — needs your numbers, not blocking build** |
| **OQ24** | **When is a deposit "forfeited" rather than "applied to a fee"?** Different accounting events: applied-to-fee discharges the deposit against a charge you raised (the *charge* is income); forfeited means keeping the deposit outright with no charge behind it (the *deposit* is income). The brief demands "deposits forfeited" as a distinct reportable figure but never says when it fires. Currently **never automatic** — it needs an explicit manager "forfeit deposit" action. Should it ever be automatic (e.g. gown never returned after N days)? | Reporting accuracy — wrong here and the P&L overstates income. | **OPEN — new, raised by implementation** |
| **OQ8/OQ9** | Full catalogue (categories → products → variants, with sale price, hire price, deposit, replacement value per variant). Confirmed: **no seeded data** — the schema is built, you enter the real catalogue via the admin portal or Phase 2's CSV import. | Phase 2 exit criterion. | **OPEN — data entry, not a blocker for schema** |
| **OQ3** | CIPC company registration number. Confirmed they have one but it isn't known yet — ships as an editable, initially-empty Settings field, omitted from the receipt when blank. | Nothing. Handled. | Deferred by agreement |

---

## RESOLVED

| # | Answer | What it changed |
|---|---|---|
| OQ30 | **Yes — "KZN / UV / NMV" are UKZN, UNIVEN and NMU.** Confirmed by the owner 2026-09-02. | All three joined price group B (migration `20260902180000`), so they get group B's hood, doctoral and masters prices. Their "membership unconfirmed" notes were cleared. The other 13 ungrouped institutions stay ungrouped — still no evidence they share a price with anything. |
| OQ32 (a) | **Diploma versus higher diploma.** The two stacked prices in group A's diploma hood cell are two qualification levels: R280.00/R350.00 for a diploma, R300.00/R380.00 for a higher diploma. Confirmed 2026-09-02. | Split into two products, `Diploma Hood` and `Higher Diploma Hood`, four variants, four price rows in the group A list. |
| OQ32 (b) | **Yes, the "Refund" column is the refundable deposit.** Charged at collection, returned on undamaged return. Confirmed 2026-09-02. | Loads into `deposit`, never into a price — deposits are a liability, not revenue. Confirms the only reading that explains the pre-school row, where the refund (R200.00) exceeds the hire (R150.00). |
| OQ32 (c) | **R250.00 — the handwritten figure supersedes the printed R200.00.** Confirmed 2026-09-02. | Gown only, cap only and sash only all hire at R250.00 with a R250.00 deposit. |
| OQ31 | **Retail. Every figure on the supplier sheets is what the graduate pays, not what EBC pays The Gown Factory.** Confirmed by the owner 2026-09-02. | Unblocks price seeding: the sheets load straight into `price_list_items` as sale prices, with no margin to apply and no cost column needed. The brief's §11.6 warned the schema would need a cost field if these were wholesale — it does not. Also settles §11.5 as moot for now: EBC is not VAT-registered, so a retail price has no VAT component to be inclusive or exclusive of, and `tax_class` stays configurable per product against the day that changes. |
| OQ29 | **30 days from issue.** Confirmed by the owner 2026-09-02. | `QUOTATION_VALIDITY_DAYS` in packages/core, so the number has one home and a reader can see where it came from. Quotations now print "Valid until <date>" instead of admitting no period was set. Company-wide rather than per order; if a branch or order type ever needs its own it becomes a setting. |
| OQ22 | **065 500 8302** — the BRIEF B1 value. Confirmed by the owner 2026-09-02 against three conflicting sources (B1 `065 500 8302`, OQ2 `065 599 8302`, the shop banner `(+27) 65 946 8671`). | Set on EBC GOWNS FLORIDA's store row, so it now prints on receipts and hire agreements. The landline `010 500 8302` was already correct. A second branch will need its own number. |
| OQ26 | **No threshold — discount amounts vary case by case, so a manager authorises *and enters* every discount.** Confirmed 2026-08-29. | No cashier allowance and no configurable threshold (the `settings` key and its hook were removed rather than left unused). In checkout, "Manager discount" asks for a manager PIN + reason **first**, then the manager types the amount — so the approver is whoever actually set the figure, not someone rubber-stamping a cashier's number. Written to `audit_log` (`discount_applied`, with approver, reason and amount) inside the same atomic batch as the sale. |
| OQ23 | **Neither (a) nor (b) as originally framed — a third answer: one flat deposit per hire agreement (R250), not summed per item.** A gown+cap hire now collects one R250 deposit total, not R250+R150. Settlement pools that flat deposit against the *whole return event's* total fees, not per line — confirmed 2026-08-28. | See ADR-011. `packages/core`'s `settleHireReturn`/`buildReturnSettlement` gained a `depositPoolCents` parameter; `hire_agreements.deposit_remaining_cents` (new column, server-trigger-derived) tracks what's left across sequential partial returns. `docs/BRIEF.md` §B6 updated. |
| OQ4 | **Answered twice. Deferred 2026-08-26, then asked for back and delivered 2026-09-11.** The shop bought GOOJPRT PT-210s, one per branch, and receipts now print to them automatically. The PDF receipt stays for WhatsApp and email. | See ADR-022 (supersedes ADR-009). Verified on the hardware at every branch on 2026-09-11 — printing, pairing, the queue when a printer is off, and reprints. |
| OQ1 | Two locations exist; **this system is built for 28 Goldman Street, Florida, Roodepoort, 1710** only. | Single store confirmed. `store_id` still on every table per Hard Rule 7 — the second branch is exactly why. |
| OQ2 | Both numbers print: Mobile + Landline `010 500 8302`. Website `www.ebcgowns.co.za`, email `florida@ebcgowns.co.za` (from banner). | Receipt template — but see OQ22, the mobile number is contested. |
| OQ5 | Not targeting a specific tablet. **Any Android 8+ device**, responsive down to phone-sized screens. | Changes the POS build target: `minSdkVersion 26`, and the sell screen must work at phone width, not just landscape tablet. This is a real change from §9's "landscape-first" — see ADR-006. |
| OQ6 | Repo `github.com/KupaMboho/ebc-gowns-pos`. Supabase region Europe (**project already exists: `ebc-gowns-pos`, `eu-west-2`**). No go-live date — quality gate first. APK sideloaded manually. **One device, two users (manager + cashier).** Owner signs off UAT after Kupa's own sign-off. | Single-device deployment materially simplifies sync — see ADR-005. |
| OQ7 | Admin hosting: **Vercel**. | Phase 1 CI/deploy target. |
| OQ11 | **Late fee: R100.00 per item per day overdue** (`10000` cents), admin-editable. | Seeded as a *policy row you confirm on first run*, not a migration default — effective-dated so past hires keep the fee that applied at the time. See ADR-007. |
| OQ12 | Remove "card machine" as a separate method. | `payment_method` enum: `cash`, `card`, `eft`, `deposit_applied`, `account`. |
| OQ13 | Courier handled **in** the system. Minimum delivery fee **R110.00**, varies by location. Providers: **Pep Paxi, Aramex, The Courier Guy, own delivery** (Gauteng). | `deliveries` table with a provider enum, a per-order fee in cents, and a tracking reference. Phase 6. |
| OQ14 | Invoice-on-account required. **Terms: 30 days. No credit limit. Statement generation required.** | Overrides my Phase 0 pushback — a minimal AR module is in scope for Phase 6: invoices, 30-day terms, per-institution statements. Still **no** dunning/credit-control automation. |
| OQ15 | Custom manufacture deposit: **% of quote**, admin-configurable. | `orders.deposit_pct` with no default; same liability accounting as hire deposits. |
| OQ16 | Bulk/custom orders: **accept oversell, surface on Exceptions.** | No hard stock reservation for orders. But see OQ20 — reservations arrive by a different door. |
| OQ17 | Keep `cleaning_in`/`cleaning_out` movement reasons. | Retained in the enum, unused. |
| OQ18 | **ID number and a physical ID copy are collected when hiring**; copies stored in a physical safe. | POPIA call: the system stores the **ID number only** as a text field on `customers`. It does **not** store, upload or image ID documents — the safe stays the system of record for copies. Lawful basis + retention documented in `DECISIONS.md` ADR-008. Never logged to Sentry. |
| OQ19 | Brand = the logo/banner colours. | Palette sampled from `media/ebc_banner.png`: navy `#12547F`, pale `#EFF7FA`, gold accent. Tokenised in `packages/ui`. |
| OQ20 | **Calendar/reservations required** — walk-ins reserve a gown for later collection. | Genuine scope addition (contradicts B11 + §3.2, but the shop banner literally says "RESERVE YOUR GOWN", so it's real business). `reservations` tables + `qty_reserved`. See ADR-003. |
| OQ21 | UI references supplied: `inspo_1.png`, `inspo_2.jpeg`, `inpo_3.webp` (POS), `admin_inspo_2.webp`, `admin_inspo_3.png` (admin). | Phase 3 sell screen: icon rail │ category chips + product grid │ cart panel (inspo_1 is the closest structural match). Admin: dark navy rail + near-white content (admin_inspo_2). |
| — | PowerSync vs. hand-rolled outbox | Hand-rolled outbox. ADR-001. |

## OQ38: Banking details for THE GOWN LINK — ANSWERED

**Asked:** 2026-09-21. **Answered:** 2026-09-21. **Status:** closed.

All four branches now have banking details on file:

- EBC GOWNS FLORIDA — Nedbank 1149939230 / 12340500, then Capitec 1051321166 / 450105
- THE GOWN FACTORY — FNB 62835404013 / 250545, Cheque
- THE GOWN CENTRE — FNB 62835404013 / 250545, Cheque (the same account as THE GOWN FACTORY)
- THE GOWN LINK — Standard Bank 10235057027 / 051001, Current

The branch code was not supplied with the rest of THE GOWN LINK's details and
was **not** filled in from Standard Bank's published universal code without
asking. A branch code is where money goes; a plausible guess printed across a
branch's invoices is the kind of error that surfaces as an unreconciled payment
weeks later. The owner confirmed 051001 on 2026-09-21.

**Still unconfirmed:** whether THE GOWN CENTRE and THE GOWN FACTORY sharing one
FNB account is deliberate. Recorded as given. Two shops on one account makes it
harder to tell which branch took which payment, so it is worth confirming.

## OQ39: Reactivating a product resurrects sizes that were retired on their own

**Found:** 2026-09-21 in review. **Status:** open. **Severity:** low, but wrong.

Deactivating a product retires its variants through a database trigger
(migration `20260913090000`). That cascade is deliberately one-way, and the
migration says so: "bringing a product back must not silently resurrect a size
that was retired on its own."

`apps/admin/src/lib/deleteOrDeactivate.ts` does exactly that. On reactivating a
product it sets `is_active = true` on **every** variant of it, including sizes a
manager had retired individually beforehand. Those sizes come back sellable
without anybody asking for them.

Doing nothing is not the answer either: a reactivated product with no active
sizes looks broken, which is why the code is there.

**The fix needs a decision**, which is why it was not made unilaterally. To
reactivate only the right sizes, the cascade has to record which variants *it*
retired — a marker column on `product_variants` (say `retired_with_product`),
set by the trigger and cleared on reactivation. That is a schema change plus a
trigger change. The column would not need to reach the tablets: the POS never
reads it, and `applyPulledRows` drops columns a build does not have.

**Alternative**, cheaper and worse: say how many sizes are inactive after
reactivating and let the manager bring back the ones they want. Correct, but
tedious for a product with fifteen sizes.
