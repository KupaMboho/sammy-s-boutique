# Architecture

For developers working on Sammy's Boutique POS. Decisions and their reasons: `DECISIONS.md`. Full
plan and phases: `PLAN.md`.

## Shape

```
apps/mobile (Expo SDK 58, Expo Router)
  screens ─► hooks (lib/data) ─► SQLite (expo-sqlite)  ◄─ source of truth on the device
                  │                    └─ _outbox ─► packages/sync ─► Supabase (ADR-017)
                  └─► packages/core  (pure TS: money, FX, pricing, stock, purchases, reports)
apps/web    static install page on Vercel (no data, no sign-in)
packages/ui design tokens + contrast checker
```

## Workspace

| Path            | What                                                                                                                                                                                                                                                                                                                                    | Tests                                                                                                                       |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `packages/core` | Domain logic, no framework imports. `money.ts`, `fx.ts`, `catalogue.ts` (categories, seed parser), `csv.ts`, `html.ts`, `auth.ts` (PIN), `cart.ts`, `sales.ts`, `stock.ts`, `purchase.ts`, `restock.ts`, `period.ts` + `reports.ts` (dashboard), `exports.ts`, `reportPdf.ts`. Seed CSV in `seed/`; report fixture in `test/fixtures/`. | Vitest                                                                                                                      |
| `packages/sync` | Outbox state machine, backoff, watermarks, sync cycle against injected adapters. Table registry + conflict rules in `types.ts`.                                                                                                                                                                                                         | Vitest                                                                                                                      |
| `packages/ui`   | Tokens (`tokens.ts`), WCAG contrast (`contrast.ts`).                                                                                                                                                                                                                                                                                    | Vitest (AA for every text pair)                                                                                             |
| `apps/mobile`   | The app. `app/` routes, `components/`, `lib/db` (schema, migrations, ids), `lib/lock` (PIN, biometrics, auto-lock), `lib/seed`, `lib/data`, `lib/sales`, `lib/stock`, `lib/products`, `lib/customers`, `lib/cart`, `lib/receipts`.                                                                                                      | Vitest: migrations, seed plan, and every writer (sale, void, refund, opening count, product) on real SQLite (`node:sqlite`) |
| `apps/web`      | `public/index.html` copied to `dist/` for Vercel.                                                                                                                                                                                                                                                                                       | —                                                                                                                           |

## Start-up sequence (apps/mobile)

1. `LockProvider` checks SecureStore for a PIN → `setup` or `locked`.
2. `AppProvider` opens SQLite, runs pending migrations (`PRAGMA user_version`), ensures a `_device` row
   (device id + receipt prefix P/T), imports the seed catalogue once.
3. The router renders under a lock overlay; the overlay disappears on PIN/biometric success.

## Data rules in code

- Repositories take a small `Db` interface (`lib/db/port.ts`): expo-sqlite in the app, node:sqlite in
  tests. `insertRow` / `updateRow` (`lib/db/writeLocal.ts`) write a row and its `_outbox` entry; a user
  action (a sale, a void) wraps all its writes in one `db.transaction`.
- Money, discounts, payments, refunds and average cost are computed in `packages/core`; repositories
  only read inputs and store results.
- Stock = `sum(stock_movements.qty)`; see `lib/data/useProducts.ts`.
- Seeded rows use UUIDv5 from natural keys (`lib/db/ids.ts`), everything else UUIDv7 with
  `expo-crypto` randomness.

## Build & release

- `eas.json` profiles: `development` (dev client APK), `preview` (internal APK, what Sammy installs),
  `production` (Play Store AAB). Needs `eas init` first (OPEN_QUESTIONS OQ9).
- CI (`.github/workflows/ci.yml`): install, seed-drift check, typecheck, lint, test, Android bundle.
- Vercel: `vercel.json` builds `apps/web` (no install step).
