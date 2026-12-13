# Project handover — EBC Gowns POS

**Prepared:** 2026-09-01 · **Built by:** Gladman Creative Designs
**For:** EBC Gowns, 28 Goldman Street, Florida, Roodepoort

Read this first. It says what exists, what is genuinely finished, what is not,
and what has to happen before real customers are served.

---

## 1. What was built

An offline-first point-of-sale, inventory and gown-hire system for a single
store.

- **A till app** for Android tablets at the counter — sales, hires, returns,
  refunds, shifts, receipts.
- **A web portal** for the owner and managers — catalogue, pricing, stock,
  staff, reports.
- **A database** holding every record, protected so that a device at the counter
  can only do counter things.

The design commitment worth knowing: **the till works with the internet off**.
That is not a fallback bolted on; it shapes the whole architecture. Sales are
written on the tablet and pushed up when a connection returns, and nothing in
the system is ever edited in place, which is what makes that safe (see ADR-001).

---

## 2. What you own

| Account | Holds | Priority |
|---|---|---|
| **Supabase** | Every business record | **Critical** |
| GitHub | The source code | High |
| Vercel | The portal's hosting | Medium |
| Expo (EAS) | Builds the tablet app | Low — only when the app changes |

**Supabase is the one that matters.** Lose the others and you lose time; lose
that one and you lose the business's records. Make sure at least two people can
get into it and that recovery details are current. `RUNBOOK.md` §6 covers
backups — including a check on the plan's actual retention, which is still
outstanding.

---

## 3. Before you can trade

These are gates, not polish. In order:

1. **Load the catalogue and an opening stock count.**
   Right now: 3 products, 9 variants, and **zero stock on any of them**. A
   cashier can open the till and sell nothing. This is data entry — either the
   CSV import or the portal — and it is the single thing standing between the
   system and real use.
2. **Deploy the portal** and set Supabase’s Site URL (`RUNBOOK.md` §3). **Done** — live at https://ebc-gowns-pos-admin.vercel.app
   Until the Site URL is right, manager invitation emails point nowhere.
3. **Build and install the tablet app** (`RUNBOOK.md` §4). This build is
   required, not optional — see §5 below.
4. **Set the damage and loss fee tiers.** One damaged tier exists — *"torn acc",
   R300*, entered 26 August and looking much more like a trial than a policy —
   and a cashier will be offered it as a real charge. There is **no "lost" tier
   at all**, so a gown that never returns cannot be charged for. Review the
   first, add the second.

---

## 4. Decisions still owed by the business

These are in `OPEN_QUESTIONS.md`. None is a defect; each is a business rule
nobody has stated, and the system shows an honest "not configured" state instead
of guessing. That is a deliberate rule of this project: **an invented business
rule is worse than a visible gap**, because it gets charged to a real customer
and nobody notices it was made up.

| | Question | Effect while unanswered |
|---|---|---|
| **OQ10** | Damage and loss fee amounts | One test-looking damaged tier live; no "lost" tier |
| **OQ22** | Which mobile number prints on receipts — three conflicting ones exist | Receipt contact block unset |
| **OQ24** | When a deposit is *forfeited* rather than applied to a fee | Only ever manual |
| **OQ25** | Automatic emailed receipts, or the current share-sheet? | Cashier shares manually |
| **OQ27** | Does opening the drawer with no sale count as an exception? | Not currently reported |
| **OQ3** | CIPC registration number | Omitted from receipts |

---

## 5. Known limitations — stated plainly

**The installed tablet app does not yet encrypt its stored session.** The
security review found the tablet's login token sitting unencrypted, and the fix
is written and committed — but it uses a native module, so it only takes effect
after the next build. Until that build is installed, a stolen tablet is still
durable API access. This is the highest-value outstanding item.

**Nothing has been tested by a real cashier.** Everything here has been verified
by automated tests, by querying the live database, and by review. That is not the
same as a person under pressure on a Saturday. Expect to find things.

**No end-to-end tests.** 286 unit tests cover the money, fee, stock and sync
logic — the parts where a bug silently corrupts records. There is no automated
test that drives the whole app through a sale.

**The admin portal was made phone-usable but never opened on a phone.** Verified
by code and compiled CSS only (ADR-014).

**The sales report is capped at 500 transactions per view** and says so when it
truncates. Its total is calculated from the rows fetched, so paginating it would
make the headline figure wrong — the cap stays until totals are computed in the
database.

**Two settings still need confirming in the Supabase dashboard:** the API "Max
rows" ceiling, and the backup plan's retention.

---

## 6. Documentation

| Document | For | Holds |
|---|---|---|
| `TRAINING_CASHIER.md` | Cashiers | Using the till, day to day |
| `TRAINING_ADMIN.md` | Owner, managers | Running the business in the portal |
| `RUNBOOK.md` | Whoever maintains it | Deploying, backups, incidents |
| `BRIEF.md` | Everyone | What the business needs and why |
| `DECISIONS.md` | Developers | Every architectural decision and its rejected options |
| `OPEN_QUESTIONS.md` | The business | Decisions still owed |
| `SECURITY_REVIEW.md` | Owner | Threat assessment and hardening |
| `QA_REPORT.md` | Owner | Pre-deployment testing |
| `CLAUDE.md` | Developers | Rules for working on this codebase |

---

## 7. Training

Roughly an hour each, and best done on the real tablet with real stock loaded.

**Cashiers** (~45 min) — unlock and lock; open a shift; a cash sale; a card sale;
a hire with a deposit; a partial return; parking a sale; a no-sale; closing and
counting. Then let them do each one unaided.

Three things to land hardest, because they are where money actually goes missing:

- **Count the drawer honestly**, opening and closing. A tidy-looking figure hides
  real problems.
- **Never re-ring a sale because a receipt failed.** The sale is already saved;
  ringing it again takes the money twice.
- **Lock the screen when you walk away.** Sales are recorded against whoever is
  unlocked.

**Managers** (~1 hour) — everything above, plus approving discounts, refunds and
voids at the till, and reading the dashboard. Emphasise that the exceptions
figure is for *review*, not accusation: it is the pattern over weeks that means
something, not a single busy Saturday.

**Owner** — the portal end to end, plus §2 (accounts) and §4 (the decisions still
owed).

---

## 8. Honest assessment

The parts that handle money are the parts most carefully built. Every calculation
that touches currency lives in one tested place, in whole cents, with no floating
point anywhere. Financial records cannot be edited or deleted — corrections are
new entries, enforced by the database rather than by convention. Stock levels are
derived from a permanent ledger. Row-level security is on every table, and a test
fails the build if that ever stops being true.

Where it is weak is exposure to reality. It has never taken a real customer's
money, never been used by someone who did not build it, and never run a
graduation-season rush. The next real risk is not in the code; it is in the gap
between a system that passes its tests and one that survives a busy Saturday.

Load the stock, install the build, and run a quiet day on it before a loud one.
