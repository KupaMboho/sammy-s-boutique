# Connecting the backup (Supabase)

For whoever sets up and builds the app. Takes about 20 minutes, once. Everything here is on
Supabase's free plan. Why it works this way: DECISIONS.md ADR-017.

You need: a Supabase account, the Expo account `gladman-creative-designs`, and this repo.

## 1. Create the project

1. <https://supabase.com/dashboard> → **New project**.
2. Organisation: see OQ17 (yours, or one under Sammy's email). Name: `sammys-boutique`.
3. Database password: generate one and keep it in your password manager. The app never uses it.
4. Region: **West EU (London)** or **Central EU (Frankfurt)**. Supabase has no African region; both
   are about the same distance from Harare.
5. Plan: Free. Wait until the project says it is healthy (a couple of minutes).

## 2. Create the tables

**SQL Editor → New query**, paste the whole of `supabase/migrations/20261214000000_baseline.sql`,
**Run**. It should finish with "Success. No rows returned".

(With the Supabase CLI instead: `supabase link --project-ref <ref>` then `supabase db push`.)

Check: **Table Editor** lists 17 tables, each marked as having RLS enabled.

## 3. One login for the business

1. **Authentication → Sign In / Providers**: keep **Email** on. Turn **off** "Allow new users to sign
   up", so nobody else can make an account. (Even if they did, row-level security would keep Sammy's
   data invisible to them.)
2. **Authentication → Users → Add user → Create new user**: Sammy's email and a strong password, with
   **Auto Confirm User** ticked. This is the email and password she types on each device.

## 4. Give the app the address and key

**Project Settings → API Keys**: copy the **Project URL** (`https://<ref>.supabase.co`) and the
**publishable** key (`sb_publishable_…`). Never use the `secret` / `service_role` key in the app.

- **Local development:** copy `apps/mobile/.env.example` to `apps/mobile/.env`, fill in both values,
  and restart `pnpm --filter @sammys/mobile dev`. `.env` is git-ignored.
- **EAS builds** (after `eas init`, OQ9), from `apps/mobile`, once per environment (`development`,
  `preview`, `production`):

  ```
  eas env:create --environment preview --name EXPO_PUBLIC_SUPABASE_URL --value https://<ref>.supabase.co --visibility plaintext
  eas env:create --environment preview --name EXPO_PUBLIC_SUPABASE_KEY --value sb_publishable_... --visibility plaintext
  ```

A build without these still works fully offline; its Backup screen says backup is not set up.

## 5. Check it end to end

On the phone:

- [ ] More → **Backup & sync** → sign in. The line changes to "Backed up just now" within a minute.
- [ ] Supabase **Table Editor → products** shows the catalogue; **settings** has one row.
- [ ] Make a sale. Within about 30 seconds, it is in **sales**, **sale_lines**, **payments** and
      **stock_movements**.

On the tablet:

- [ ] Sign in with the same email and password. The phone's sale appears in Sales, and stock matches.
- [ ] Products are not doubled (both seeded the same catalogue; the ids match).

Both (the Phase 5 acceptance test):

- [ ] Count a product to 1. Put both devices in flight mode. Sell it on both.
- [ ] Turn the network back on, tap **Back up now** on each, wait 15 seconds, and tap it again on each.
      Both show the product at **−1**, and both sales are listed.
- [ ] Uninstall the app from one device, install it again, set the PIN, sign in. Every sale is back and
      the dashboard matches the other device.

Security:

- [ ] **Advisors → Security Advisor** shows no errors for the `public` tables.

## 6. The admin website and staff (ADR-018)

1. **Server update.** The staff migration (`supabase/migrations/20261214220902_staff_roles.sql`) must
   be on the server **before** the phone syncs with this version of the app: the app now records who
   wrote each row, and the server needs that column. Preview with
   `npx supabase db push --dry-run`, then `npx supabase db push --yes`.
2. **Staff login service.** `npx supabase functions deploy staff-login`. It uses the server's own
   secret key, which Supabase provides to functions automatically; nothing to paste anywhere.
3. **Run the website locally:** copy `apps/admin/.env.example` to `apps/admin/.env`, fill in the same
   URL and publishable key as the app (prefixed `VITE_`), then `pnpm --filter @sammys/admin dev`.
   Sign in with the owner's email and password.
4. **Host it on Vercel:** New Project → import the GitHub repository → **Root Directory**
   `apps/admin` (it has its own `vercel.json`) → add `VITE_SUPABASE_URL` and `VITE_SUPABASE_KEY` as
   environment variables → Deploy. Then in Supabase, **Authentication → URL Configuration**: set the
   **Site URL** to the Vercel address, so password-reset links open the website.
5. **Add staff** on the website's Staff page: name, role and (for a website login) email. **Give
   login** sets a starting password; tell it to the person. On the phone, each person picks their name
   and enters their own PIN.

## When something goes wrong

- **"That email and password don't match."** Check the user in Authentication → Users is confirmed.
- **"Could not find the function public.sync_pull"**: step 2 was not run on this project.
- **Changes stuck on the Backup screen** with a column or check-constraint error: the device and the
  server schemas differ. A new device migration needs a matching file in `supabase/migrations/`
  (`serverSchema.test.ts` fails in CI until it has one).
- **Project paused** (free plan, after about a week unused): Dashboard → **Restore project**. The
  devices keep working offline and catch up afterwards (OQ18).

## Changing the schema later

Append-only, like the device: add `supabase/migrations/<timestamp>_<name>.sql`, never edit the
baseline. Add the same column to the device in a new `MIGRATIONS` entry. Run it in the SQL editor
(or `supabase db push`) **before** shipping the app build that writes the new column.
