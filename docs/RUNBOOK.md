# Runbook — EBC Gowns POS

Operating manual for whoever keeps this system running. Written for someone
competent but new to it: every command is one you can paste, and every step says
what it changes and how to tell it worked.

For *how to use* the software, see `TRAINING_CASHIER.md` (tablet) and
`TRAINING_ADMIN.md` (portal). This file is about keeping it alive.

---

## 1. What runs where

| Piece | Where it lives | How it ships |
|---|---|---|
| Admin portal (web) | Vercel, built from `apps/admin` | Push to `main` → Vercel builds |
| POS (Android tablet) | The tablet itself, an APK | `eas build`, then install the APK |
| Database, auth, storage | Supabase project `xaqryjdesxrgfqsdtxyr` (eu-west-2) | `pnpm db:push` |
| `provision-account` | Supabase Edge Function | `supabase functions deploy` |

The tablet talks straight to Supabase. There is no server of ours in between —
nothing to restart, nothing to keep patched. If Supabase is up and the tablet
has its local database, the shop can trade.

**The tablet keeps selling with the network off.** That is the design, not a
fallback: sales are written locally and pushed when a connection returns
(ADR-001). An outage is not an incident unless it lasts long enough to matter
for reporting.

---

## 2. Accounts you need

Hand these over as part of the project. Without all four, nobody can operate it.

| Account | Used for | Notes |
|---|---|---|
| GitHub — `KupaMboho/ebc-gowns-pos` | Source of truth | Vercel deploys from `main` |
| Vercel | Hosting the portal | Connected to the GitHub repo |
| Supabase | Database, auth, storage | Holds every business record |
| Expo (EAS) | Building the tablet APK | Only needed when the app changes |

**The Supabase account is the one that matters.** Losing the others costs time;
losing that one loses the business's records. Make sure more than one person can
get into it, and that recovery details are current.

---

## 3. Deploying the admin portal

Once connected (§3.1), deployment is: **push to `main`**. Vercel builds and
publishes. `vercel.json` at the repo root drives the build, so don't override
build settings in the dashboard.

### 3.1 First-time connection

1. **vercel.com/new** → import `KupaMboho/ebc-gowns-pos`.
2. **Root Directory: leave as the repository root.** Not `apps/admin` — the
   portal depends on three workspace packages and won't build in isolation.
3. **Framework Preset: Other.** `vercel.json` already specifies everything.
4. Add environment variables, for **Production, Preview and Development**:

   | Name | Value |
   |---|---|
   | `VITE_SUPABASE_URL` | `https://xaqryjdesxrgfqsdtxyr.supabase.co` |
   | `VITE_SUPABASE_ANON_KEY` | Supabase → Settings → API → `anon public` |

   The anon key is *designed* to be public — it is in the browser bundle either
   way, and every table is protected by row-level security, not by hiding it.
   The **service role** key is the dangerous one: it belongs only in the edge
   function's secrets and must never appear in `apps/admin` or `apps/pos`.

5. Deploy.

### 3.2 Immediately after the first deploy — do not skip

**Supabase → Authentication → URL Configuration:**

- **Site URL** → your Vercel production URL.
- **Redirect URLs** → add the Vercel URL, and keep `http://localhost:5173` for
  local development.

Manager invitations and password resets send people to whatever Site URL says.
Left at localhost, every invite email points at a machine that isn't theirs —
the email arrives, the link is simply dead. Nothing errors; it just doesn't work.

### 3.3 Checking a deploy

Open the site and hard-refresh. Then check a deep link — e.g. `/reports/sales` —
**by pasting it into the address bar**, not by clicking through. That is what
proves the SPA rewrite works. Clicking from the dashboard is routed in the
browser and passes even when the CDN would 404.

---

## 4. Deploying the tablet app

The POS is not an app-store app. It is an APK you install on the store's
tablets.

```bash
cd apps/pos
npx --yes eas-cli@latest login    # needs access to `gladman-creative-designs`
npx --yes eas-cli@latest build --profile preview --platform android
```

`npx` rather than `npm install -g eas-cli`: on a default macOS setup the global
install fails with EACCES because /usr/local/lib is not user-writable. Do not
reach for `sudo` — it leaves root-owned directories inside the npm tree and the
next ordinary install fails in a far more confusing way. `npx` needs no install
at all. If you want a short `eas` command, `pnpm add -g eas-cli` installs into
the user-owned ~/Library/pnpm and works without elevation.

Commands below are written as plain `eas ...` for readability; prefix each with
`npx --yes eas-cli@latest` if you did not install it.

### 4.0 First, the environment variables — or the app crashes on launch

`apps/pos/.env.local` is gitignored, and **EAS builds on Expo's servers, not your
laptop**, so it never sees that file. Expo inlines `EXPO_PUBLIC_*` values into
the JavaScript bundle at build time; with none present, `lib/supabase.ts` throws
the moment the app starts. The tablet shows a crash, not a login screen.

Verified: exporting with the file moved aside and the bundler cache cleared
produces a bundle containing zero occurrences of the Supabase URL.

Register them with EAS once, and every later build picks them up:

```bash
eas env:set --scope project --name EXPO_PUBLIC_SUPABASE_URL \
  --value https://xaqryjdesxrgfqsdtxyr.supabase.co \
  --visibility plaintext --environment preview --environment production

eas env:set --scope project --name EXPO_PUBLIC_SUPABASE_ANON_KEY \
  --value '<anon public key from Supabase → Settings → API>' \
  --visibility plaintext --environment preview --environment production
```

Check with `eas env:list` (it prompts for which environments to show —
select preview and production).

`eas env:create` is deprecated in favour of `env:set`; on an older CLI the
equivalent is `eas secret:create --scope project --name ... --value ...`.

**Both must be `plaintext`.** `EXPO_PUBLIC_` means "embed this in the app", so
marking such a variable `sensitive` or `secret` is a contradiction and EAS will
not inline it into the client bundle. It fails silently: the build succeeds, the
value is simply absent, and the tablet reports "Invalid API key" at device setup
with no clue why. This cost a build — the anon key was created `sensitive` and
never reached the APK, while the plaintext URL did.

Both values end up readable inside the APK regardless — that is what
`EXPO_PUBLIC_` means, and the anon key is public by design. Keeping them in EAS
rather than in `eas.json` is about not committing credentials to git, not about
hiding them from someone holding the APK.

Each build profile in `eas.json` declares its `environment`, which is how EAS
knows which set of variables to inject. A profile without one gets none.

`preview` produces an APK for direct install — the right profile for the store.
`production` produces an app-bundle for Play Store submission, which this
project does not use.

EAS emails a download link when the build finishes. Open it on the tablet and
install. Android will warn about installing outside the Play Store; that is
expected for internal distribution.

### 4.1 When a rebuild is actually required

JavaScript changes alone do not need a rebuild if you use OTA updates. A **new
build is required** whenever native code changes — a new native module, changed
permissions, or an SDK upgrade.

**One is outstanding right now:** the encrypted-session work in
`docs/SECURITY_REVIEW.md` §3.1 added `expo-secure-store`, a native module. The
code falls back to unencrypted storage when the module is absent, so the
currently installed binary is *still storing its session in the clear*. It
starts protecting anything only after the next build.

### 4.2 Setting up a tablet

1. Install the APK.
2. Open the app — it asks for device credentials, created in the portal under
   **Staff → Tablets**.
3. After that the tablet stays signed in. Cashiers unlock with a PIN, not a
   password.

If a tablet is lost or stolen: **Staff → Tablets → Revoke**. This deletes the
tablet's login outright rather than rotating a password, because the threat is a
token already copied off the device, and only deleting the identity invalidates
every outstanding one. Past receipts still resolve. The tablet can be set up
again as a new identity.

---

## 5. Database changes

Migrations are plain SQL in `supabase/migrations/`, applied in filename order.
There are 19 of them.

```bash
pnpm db:push      # apply pending migrations to the linked project
pnpm db:types     # regenerate TypeScript types afterwards — commit the result
```

Rules that are enforced, not merely encouraged:

- **Every table has row-level security.** CI fails the build if any table
  doesn't (`CLAUDE.md` rule 6).
- **No seed data, ever.** Empty lists are a real state, not a bug to paper over.
- **Financial tables are append-only**, enforced by database triggers. Sales,
  payments and deposits reject UPDATE and DELETE. A correction is a new
  compensating row — a void or a refund — never an edit. This is deliberate: it
  is what makes the whole audit trail trustworthy, and it means *you cannot
  quietly fix a mistake in the database*.

### 5.1 Edge function

```bash
supabase functions deploy provision-account
```

Handles creating cashiers, inviting managers, setting PINs, deactivating staff
and revoking devices. It runs under the service role and checks the caller is an
owner. Its secrets live in Supabase → Edge Functions → Secrets, never in the
repo.

---

## 6. Backups

Supabase takes automatic daily backups on paid plans. **Confirm which plan this
project is on and what retention it actually has** — on the free tier, backup
coverage is limited, and finding that out during an incident is too late.

A manual snapshot before anything risky:

```bash
supabase db dump --linked -f backup-$(date +%F).sql
```

Take one before any migration that alters existing data. Store it somewhere that
isn't the same laptop.

---

## 7. Things that will happen

### "Device or staff not ready" on the tablet

The tablet has no device session, or no staff record it can unlock against.
Re-enter device credentials from **Staff → Tablets**. If that fails, check the
device row still exists and is linked.

### A sale isn't showing in the portal

Check the tablet is online and its outbox has drained — the POS shows sync
status. Sales are queued locally and pushed; a delay is normal, a permanent
backlog is not. Failed pushes surface in the app rather than being dropped.

### The portal loads but looks unstyled, or dialogs are see-through

A broken or partial `node_modules` — Tailwind's base layer fails to build, so
the CSS variables behind every surface never load. Fix:

```bash
rm -rf node_modules apps/*/node_modules packages/*/node_modules
pnpm install
```

`pnpm install` on its own will **not** fix this. It reports "Lockfile is up to
date" and does nothing, because it tracks its own state rather than verifying
what is actually on disk. The tree must be removed first. (This happened on
2026-08-29; the colour fallbacks added afterwards mean a repeat degrades to an
un-themed surface rather than an invisible one.)

### A cashier has left

**Staff → Deactivate.** Do not delete them — their name is attached to past
sales, and those records are immutable by design. Deactivating stops the PIN
working while leaving history intact.

---

## 8. Health checks

Quick things worth knowing how to check:

```bash
# Are all tables still protected?  Expect 0.
supabase db query --linked "select count(*) from public.assert_all_tables_have_rls();"

# Can the shop actually trade?  variants_with_stock must be > 0.
supabase db query --linked "select
  (select count(*) from public.product_variants where is_active) as variants,
  (select count(*) from public.stock_levels where qty_available > 0) as variants_with_stock;"
```

The second is not academic. **As of 2026-09-01 it returns 0** — the catalogue
exists but no variant has any stock, so a cashier can open the app and ring up
nothing. Loading real opening stock is the gate on live trading, and it is data
entry rather than development work.

---

## 9. Where the knowledge is

| Document | What it holds |
|---|---|
| `BRIEF.md` | What the business needs and why |
| `DECISIONS.md` | Every architectural decision, with the options rejected |
| `OPEN_QUESTIONS.md` | Decisions still owed by the business — read before assuming |
| `SECURITY_REVIEW.md` | Threat assessment and what was hardened |
| `QA_REPORT.md` | Pre-deployment testing and findings |
| `CLAUDE.md` | The rules any developer on this codebase must follow |

`OPEN_QUESTIONS.md` is the one people skip and shouldn't. Several items there —
the receipt phone number, damage fee tiers — surface in the UI as an explicit
"not configured" state rather than a guessed default. That is deliberate: an
invented business rule is worse than a visible gap.
