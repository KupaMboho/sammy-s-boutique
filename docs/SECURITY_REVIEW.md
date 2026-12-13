# Security Review — EBC Gowns POS + Admin

**Date:** 2026-08-29 · **Scope:** the tablet app, the admin portal, the Postgres/RLS layer, the edge
function, storage, and the dependency tree.

**Short answer to "how likely are we to be hacked":** **low from the internet, and it was moderate from a
stolen tablet until this review — that gap is now closed.** The realistic threat to this business is not a
remote attacker; it is the tablet walking out of the shop.

---

## 1. The finding that mattered

### A stolen tablet was durable API credentials, not just a device

**Severity: HIGH. Fixed and verified.**

`ADR-010` claims the device account is *"intentionally the lowest privilege in the system"* and that a
lost or stolen tablet *"cannot rewrite store settings, tax config, or hire policy even with valid
credentials."*

That was only ever true of one table. **Exactly 1 of 113 RLS policies checked a role.** Every other policy
asked only *"is this row in your store?"* — which the tablet's own session satisfies. So anyone holding
the tablet could have:

- **Rewritten any price** — sold a R2,000 gown for R1, repeatedly, and it would reconcile perfectly.
- **Promoted themselves.** `staff` was fully writable, and it carries `role` and `pin_hash`. Set your own
  PIN, make yourself owner, lock the real owner out.
- **Read and altered every customer record**, including the ID numbers stored under `ADR-008` — a POPIA
  matter, not just a business one.
- **Edited the catalogue, devices, hire policy and damage fee tiers.**

What makes this more than theoretical: the session is stored in **AsyncStorage, unencrypted** (a
documented deviation from ADR-010's `expo-secure-store`, taken because of its 2KB limit) and
**auto-refreshes indefinitely**. Extract the token once and you have lasting API access from any machine —
no tablet required after that.

**Fixed** in `20260829120000_restrict_config_writes_to_admins.sql`. Configuration and identity tables
(catalogue, pricing, settings, institutions, devices, stocktakes, hire policy) are now **owner/manager
write**; reads stay store-scoped so the tablet can still sell offline. Role-checking policies went from
**1 to 37**.

`staff` needed more than a policy, because RLS cannot say "only this column". The tablet has exactly one
legitimate reason to write it — re-saving its own `pin_hash` at the current bcrypt cost (ADR-013) — so
`authenticated` now holds a **column-level grant on `pin_hash` alone**. Creating, renaming, promoting and
deactivating all run through the edge function under the service role, which checks the caller is an owner.

**Verified by simulating a device session against the live database:**

| Attempt as the tablet | Before | After |
|---|---|---|
| Promote a cashier to owner | would succeed | **permission denied** |
| Rewrite all 9 product prices | would succeed | **0 rows changed** |
| Re-hash its own PIN (legitimate) | succeeds | **still succeeds** |
| Read catalogue / policy / staff PINs | succeeds | **still succeeds** |
| Ring up a sale, add a walk-in customer | succeeds | **still succeeds** |

---

## 2. What held up well

- **RLS on all 35 tables**, every one with policies. No table is silently open.
- **No secrets in the repo or in git history.** No `.env` file was ever committed; the service-role key
  exists only inside the edge function, never in client code. The anon key is public by design.
- **Financial tables are append-only at the database level** — `transactions`, `payments`,
  `transaction_lines`, `deposit_ledger`, `hire_returns` and the rest reject UPDATE and DELETE by trigger,
  not merely by convention. I confirmed this by trying.
- **PINs are properly hashed** (bcrypt, cost 8) and hashed *in the browser* when set, so a raw PIN never
  crosses the wire. The edge function rejects anything that isn't a bcrypt hash, so a raw PIN posted by
  mistake cannot be stored as though it were one.
- **The batch RPC is not injectable.** Table names are checked against a fixed allowlist and interpolated
  with `%I`; columns come from `pg_attribute`; values go through `jsonb_populate_record`. It runs
  `SECURITY INVOKER`, so it cannot be used to escape RLS — and its allowlist deliberately excludes
  `staff`, `devices` and the catalogue.
- **The provisioning function refuses unauthenticated callers** and returns *"Invalid session"* to the
  anon key alone — verified live.
- **Password reset does not leak account existence:** the confirmation is identical whether or not the
  address has an account.

---

## 3. Remaining risks, honestly

### 3.1 Session storage — FIXED, pending a new build

The tablet's session was held in AsyncStorage in plain text and refreshes forever, so an extracted token
was durable API access rather than a device-bound one.

`apps/pos/lib/secureSessionStorage.ts` now stores it in SecureStore (Android Keystore), **chunked across
keys** to get past the ~2KB per-value limit that made ADR-010 reject SecureStore in the first place —
splitting a blob is verifiable in a way hand-rolled crypto is not, and the keystore is what actually
protects the bytes.

Two deliberate properties: it **falls back to AsyncStorage** when the native module is absent, so a binary
built before this change keeps working instead of hard-crashing; and on first run with SecureStore present
it **migrates the existing session across**, so nobody is signed out and asked for device credentials
they don't have to hand at the counter.

**This only takes effect once a new APK is built** — `expo-secure-store` is a native module, so the
currently installed build will keep using the fallback.

### 3.2 Customer PII is readable by the tablet — MEDIUM (POPIA)

`customers.id_number` is stored under ADR-008 and is readable by any store-scoped session. That is
necessary for the counter, but it means a compromised tablet is a personal-information breach, which under
POPIA carries a notification duty. The existing controls (no ID images, masking in admin lists) are sound;
the exposure is the tablet itself.

### 3.3 Dependency vulnerabilities — LOW in practice

Was 32 advisories (2 critical, 18 high) — **all in build tooling**: `@expo/cli`, `metro-config`, `vitest`,
`vite`, `postcss`, `node-tar`. **None ship to the tablet or the browser.**

Patched down to **23** via workspace overrides (`tar`, `postcss`, `@xmldom/xmldom`, `image-size`), holding
to patch-level bumps within the same major so the toolchain's own version ranges still resolve. Verified
the full build, typecheck and 279 tests still pass afterwards.

The two remaining criticals are deliberately **not** patched, because the fix costs more than the risk:

- `tar` needs a **major** bump (6 → 7) inside `@expo/cli`, the very tool that builds and serves the app.
  The advisory is a denial of service triggered by extracting a hostile archive on a developer machine.
- `vitest` needs 2 → 3, a major upgrade of the test runner, and the advisory applies only when the
  **Vitest UI server** is listening. This project only ever runs `vitest run`; that code path is never
  reached.

Both should ride along with the next Expo SDK upgrade rather than being forced now.

**Also found and fixed:** the `zod` override lived in `package.json`'s `pnpm.overrides`, which pnpm 10 no
longer reads — it had been silently inert. Moved to `pnpm-workspace.yaml`, where pnpm actually looks.

### 3.4 Product images are world-readable — ACCEPTED

The `product-images` bucket is public-read by deliberate design (an `<img>` needs a plain URL) and
documented as such. Writes are store-scoped. Gown photos are not sensitive.

### 3.5 One tablet, one shared account — ACCEPTED, but know the limit

Cashier-level restrictions (no voids, no refunds, no discounts without a manager PIN) are enforced **in the
app**, not the database. Anyone with the device token and an HTTP client can still post a transaction
directly. That is tolerable for one trusted tablet behind a counter; it would not be for a second location
or a less-trusted device.

---

## 4. Recommendations, in priority order

1. **Encrypt the stored session** (3.1) — the single highest-value remaining item.
2. **Device revocation — DONE.** Staff → Tablets now has "Revoke device". It deletes the tablet's auth
   identity rather than rotating a password, because the threat is a refresh token already extracted from
   the device and only deleting the user reliably invalidates every outstanding token. The `devices` row
   is kept and unlinked, so past receipts still resolve and the tablet can be re-provisioned as a new
   identity. Owner-only, enforced in the edge function.
3. **Consider a session lifetime** for the device account. Indefinite refresh is convenient and is exactly
   what makes a stolen token durable. Now partly mitigated by 3.1 and by revocation, but still worth a
   decision.
4. Build-tool dependencies — partly patched (3.3).
5. Revisit all of the above if a second device or location is ever added.

---

## 5. So — how likely are we to be hacked?

**Remotely: unlikely.** There is no public attack surface beyond Supabase itself, no secrets in the repo,
RLS is universal, the one custom RPC is injection-safe, and the edge function authenticates properly.

**Via a stolen tablet: this was the real risk, and it was materially worse than the architecture claimed.**
It is now much narrower — a thief gets read access to catalogue and customer data and the ability to post
sales, but can no longer rewrite prices, promote themselves, or lock out the owner.

**The most likely "breach" remains mundane and internal:** a shared PIN, a tablet left unlocked on the
counter, or someone who has left still knowing a PIN. The PIN lockout and the audit trail help; the Staff
screen now makes deactivating a leaver a real action rather than a SQL statement.
