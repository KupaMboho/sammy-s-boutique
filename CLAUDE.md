# CLAUDE.md — Sammy's Boutique POS

Standing rules for every session in this repo. Read `docs/BRIEF.md` for full context.

## Project

Offline-first point-of-sale and business performance app for Sammy's Boutique, a one-person mobile
nail-supplies business (sells in USD, buys stock in ZAR). Android phone + tablet, receipts shared to
WhatsApp as PDF/text. Built by Gladman Creative Designs.

> **Transition note:** this repo was forked from the EBC Gowns POS as a baseline. The rules below
> still describe EBC and are rewritten in Phase 0. Until then, the Sammy's Boutique brief wins wherever
> they disagree (USD not ZAR, seed catalogue allowed with `needs_review`, one user, no branches, no hire).

## Hard rules

1. **No seeded, demo, mock, sample or placeholder data.** Not in migrations, not in components, not as
   "example" rows. Every list gets a real empty state. Test fixtures live in test files only.
2. **Never invent a business rule.** Unknown deposit amounts, fee policies, tax treatment or pricing go
   into `docs/OPEN_QUESTIONS.md` and surface in the UI as an explicit unconfigured state. Do not ship a
   plausible default silently.
3. **Money is integer cents.** No floats on currency, ever. Format at the display edge only.
4. **Stock is an append-only ledger.** Write rows to `stock_movements`. Never `UPDATE` a quantity column
   directly from a client. Levels are derived.
5. **Financial records are immutable.** Sales, payments, returns and cash movements are append-only.
   Corrections are compensating events (void/refund rows), never edits or deletes.
6. **RLS on every table, scoped by `store_id`.** No exceptions. There is a test that fails if a table
   has RLS disabled — keep it passing.
7. **Every transactional table carries `store_id`** even though there is one store today.
8. **IDs are client-generatable UUIDs (v7).** Nothing the tablet needs immediately may depend on a
   database sequence.
9. **Offline is a first-class state**, not an error condition. Anything the tablet does must work with
   the network off and reconcile on reconnect.
10. **Receipt delivery never blocks a sale.** Commit locally first, generate the receipt PDF second,
    offer print/share with retry. (v1 has no thermal printer — see domain notes below.)

## Conventions

- TypeScript strict. No `any` without a comment explaining why.
- Domain logic lives in `packages/core` as pure functions with no framework imports, and is unit tested.
  If it calculates money, it belongs there and it has tests.
- Zod schemas at every boundary (form input, API response, sync payload).
- Server-side validation of all totals in Postgres functions. Never trust a client total.
- Conventional commits (`feat:`, `fix:`, `refactor:`, `chore:`, `docs:`, `test:`).
- Design tokens in `packages/ui`. No raw hex values or magic spacing numbers in components.
- Timezone `Africa/Johannesburg`; store `timestamptz` in UTC. Currency ZAR, locale `en-ZA`.
- Record both `occurred_at` (device clock) and `recorded_at` (server clock) on every event.

## Working style

- **Plan before building.** For anything non-trivial, state the approach and wait for confirmation.
- Small, reviewable commits. Each phase ends runnable and demoable.
- **Justify every new dependency** in the commit message. Prefer the platform.
- Update `docs/DECISIONS.md` when you make an architectural call (context → options → decision →
  consequences).
- **Push back.** If a request is wrong, expensive, or over-engineered for a one-store business, say so
  before implementing it. Do not quietly build the wrong thing well.
- Don't add features that aren't asked for. CRM, e-commerce, loyalty and serialised item tracking are
  explicitly out of scope.

## Domain notes that trip people up

- **Gowns have no barcodes or serial numbers.** Inventory is quantity-per-variant. A customer hires
  "1 × Bachelor Gown, Size L" and receives any gown from that bin. Never design serialised tracking,
  scan-to-issue, or per-item history.
- **Deposits are a liability, not revenue.** Model and report them separately from sales. Getting this
  wrong corrupts every financial report in the system.
- **Partial returns are normal.** A graduate returns the gown but keeps the cap another day. Hire lines
  track `qty_out`, `qty_returned`, `qty_lost`, `qty_damaged` independently.
- **Phone number is the primary lookup key** for returns. It's what a customer remembers, not a receipt
  number.
- Graduation season is bursty. The sell path is the hot path — optimise taps-to-complete above all else.
- **Sync is hand-rolled (outbox + watermark pull), not PowerSync/ElectricSQL/WatermelonDB.** This works
  specifically because nothing in this schema is ever mutated in place — see ADR-001 in
  `docs/DECISIONS.md`. Don't introduce a sync framework without a new ADR superseding it.
- **VAT is currently switched off** (EBC is not VAT-registered) but the field must stay configurable per
  product, not hardcoded to zero — see `docs/OPEN_QUESTIONS.md`.
- **No Bluetooth/ESC/POS thermal printing in v1** — deferred to a later version (ADR-009 supersedes
  ADR-002). Receipts are a PDF generated on-device offline (`packages/core/src/receipt.ts`), printed via
  the OS print dialog (`expo-print`) or shared via the OS share sheet (`expo-sharing`). Don't reintroduce
  raw ESC/POS command handling without the client asking for it back.

## Definition of done

- [ ] TypeScript strict, no unexplained `any`
- [ ] Core money/fee/stock logic unit tested, including partial returns, over-returns, 100% discounts
      and cent-boundary rounding
- [ ] RLS policy written and tested for any new table
- [ ] Empty, loading and error states implemented
- [ ] Offline behaviour tested for anything the tablet touches
- [ ] `docs/DECISIONS.md` updated if an architectural decision was made
- [ ] No seeded data