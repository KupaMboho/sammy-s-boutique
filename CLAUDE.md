# CLAUDE.md — Sammy's Boutique POS

Standing rules for every session in this repo. The approved plan is `docs/PLAN.md`; the "why" behind
architectural calls is `docs/DECISIONS.md`.

## Project

Offline-first point-of-sale and business performance app for **Sammy's Boutique**, a one-person mobile
nail-supplies business in Zimbabwe. She sells in **USD** on the move (clients' homes, salons) and buys
stock from a South African supplier in **ZAR**. Android phone + tablet (iOS-ready). Receipts are shared
to WhatsApp as PDF or text. Built by Gladman Creative Designs. Forked from the EBC Gowns POS (ADR-002).

## Hard rules

1. **Money is integer cents.** USD cents for sales, ZAR cents for supplier costs; column names say which
   (`*_usd_cents`, `*_zar_cents`). No floats, ever. Format at the display edge only.
2. **FX rates are integers:** `zar_per_usd_e4` = ZAR per 1 USD × 10 000. Convert only through
   `packages/core/src/fx.ts`. Every purchase stores the rate it used.
3. **Sale lines snapshot** unit price and unit cost (USD) at the time of sale. Historical profit never
   changes when prices or costs change.
4. **Stock is never edited.** It is the sum of `stock_movements`. Never add a quantity column.
5. **Weighted average cost** in USD, derived from the ledger (ADR-011). `products.avg_cost_usd_cents` is a
   cache, never the source of truth, and never trusted from sync.
6. **Every synced row** has `id` (device UUIDv7), `created_at`, `updated_at`, `deleted_at`, `device_id`.
7. **Nothing financial is hard-deleted.** Sales are voided or refunded with a reason; movements are
   reversed by new movements. Soft-delete (`deleted_at`) everything else.
8. **App lock:** PIN (bcrypt, SecureStore) + optional biometrics. Never store or log a raw PIN.
9. **Offline is normal.** Every feature works with no network; sync is background catch-up. Never block a
   sale on the network or on stock levels (ADR-007).
10. **Never invent a business rule or number.** Unknown prices, costs, pack sizes, rates go in
    `docs/OPEN_QUESTIONS.md` and show in the app as an explicit "to confirm" state. The seed catalogue is
    the only seeded data, and it is flagged `needs_review` (ADR-006).

## Conventions

- TypeScript strict (TS 6). No `any` without a comment explaining why (lint enforces).
- Domain logic lives in `packages/core` as pure functions with tests. If it calculates money, stock, FX
  or a report number, it belongs there and it has tests.
- Zod at boundaries (forms, sync payloads, CSV) as they are built.
- Design tokens from `@sammys/ui`. No raw hex or magic spacing in components. Every new text/background
  pairing gets a row in `packages/ui/src/tokens.test.ts` (WCAG AA). Tap targets ≥ 48px.
- Styling is React Native `StyleSheet` + tokens (no NativeWind, ADR-003).
- Local schema changes: append a new entry to `MIGRATIONS` in `apps/mobile/lib/db/schema.ts`. Never edit
  a shipped one.
- Timezone `Africa/Harare`; store UTC ISO-8601 text.
- Conventional commits (`feat:`, `fix:`, `chore:`, `docs:`, `test:`). Small commits.
- Seed CSV edits: run `pnpm seed:gen` and commit the regenerated `products.ts`.

## Working style

- Plan before building anything non-trivial; wait for confirmation.
- **Ask before adding any paid service or third-party dependency** not already in the stack.
- Each phase ends with an installable build and a demo checklist (`docs/PLAN.md` §6).
- Record architectural calls in `docs/DECISIONS.md` (context → decision → consequences).
- Push back on anything over-engineered for a one-person business.

## Out of scope for v1 (design for, don't build)

Receipt printer (no Bluetooth code in v1, ADR-010), barcode scanning (`products.barcode` is reserved),
staff/roles, multiple shops, online store, EcoCash API, WhatsApp Business API.

## Commands

```
pnpm install            # Node ≥ 22.13 (CI uses 24), pnpm 10
pnpm test               # all unit tests
pnpm typecheck && pnpm lint
pnpm --filter @sammys/mobile dev          # Expo dev client
pnpm --filter @sammys/mobile bundle:check # Android bundle smoke test
```

## Definition of done (per change)

- [ ] Strict TS, lint clean, tests green
- [ ] Money/stock/FX/report logic in `packages/core` with tests, including rounding edge cases
- [ ] Works offline; empty, loading and error states present
- [ ] Contrast and tap-target rules respected
- [ ] `docs/DECISIONS.md` updated if an architectural call was made
