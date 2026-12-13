# Running the business — EBC Gowns admin portal

For the owner and managers. This is the website, not the till.

The portal is where the shop is set up and reviewed: what you sell, what it
costs, what's in stock, who works the till, and what the numbers say. It works
on a laptop and on your phone, so you can check on things from the road.

---

## Who can do what

Three roles. They are fixed in the software, not a settings screen you can edit —
deliberately, so nobody can quietly grant themselves more.

| | Cashier | Manager | Owner |
|---|:---:|:---:|:---:|
| Ring up sales and hires | ✅ | ✅ | ✅ |
| Take returns | ✅ | ✅ | ✅ |
| Void a sale, refund | — | ✅ | ✅ |
| Discounts and price overrides | — | ✅ | ✅ |
| Adjust stock, forfeit a deposit | — | ✅ | ✅ |
| Cancel an order | — | ✅ | ✅ |
| Close a shift that's out of balance | — | ✅ | ✅ |
| Edit catalogue, hire policy, damage fees | — | ✅ | ✅ |
| **Add or remove staff** | — | — | ✅ |
| **Change store settings** | — | — | ✅ |

**Cashiers never sign in to the portal.** They only use the tablet, with a PIN.
Managers and owners sign in here with an email and password.

A cashier can still *do* a manager action at the till — a manager comes over and
enters their PIN to approve it. Every one of those is recorded with both names.

---

## Signing in and adding people

**Staff** (owner only).

- **Add cashier** — creates a till user. You set their PIN and give it to them.
  You cannot read a PIN back later; it is stored scrambled. If it's forgotten,
  reset it.
- **Invite owner or manager** — sends an email invitation. They click the link
  and choose their own password. You never see or set it.
- **Reset PIN**, **Deactivate**, and **Tablets → Revoke**.

**Deactivate people who leave; never delete them.** Their name is attached to
every sale they rang, and those records cannot be changed by design. Deactivating
stops the PIN working and leaves the history honest.

> If an invitation email arrives but the link doesn't work, the site address is
> probably not configured in Supabase yet — see `RUNBOOK.md` §3.2.

---

## Setting up what you sell

Do these in order. Each one needs the one before it.

1. **Categories** — the groups on the till's tabs (Gowns, Caps, Hoods…).
2. **Products** — the items themselves. Everything can be both sold and hired by
   default; restrict a product if it can only be one.
3. **Stock** — sizes and variants, with their prices, and how many you have.

**CSV Import** loads a catalogue in bulk rather than typing it in. Use it for the
initial load.

### About prices and deposits

Each variant carries its sale price, hire price, deposit and replacement value.

The **deposit is money you hold on the customer's behalf** — it is not income. The
system reports it separately and you should read it that way. Treating deposits as
takings is the single easiest way to convince yourself the business is doing
better than it is.

---

## The dashboard

What happened today: takings, transactions, active and overdue hires, deposits
held, low stock, and exceptions.

**Exceptions today** is the one to look at daily. It counts four things that
deserve a second pair of eyes:

| | What it means |
|---|---|
| **Oversell** | Stock went negative — two tablets sold the last gown while offline |
| **Variance** | A till closed with cash that didn't match what was expected |
| **Void** | A completed sale was reversed |
| **Override** | A manager approved a discount, refund or write-off |

None of these is proof of anything wrong. A busy Saturday produces some
honestly. They are simply the things worth a glance — and the pattern over time
tells you more than any single day. Click through to the full report for names,
reasons and times.

---

## Day-to-day

**Hires** — who has what, and what's overdue. Filter to **Overdue** and export the
call sheet to get a list of names and phone numbers to ring. The export covers
every overdue hire, not just what's on screen.

**Reservations** — gowns held for collection.

**Orders** — custom manufacture, courier deliveries and institution bulk orders,
moved along a status at a time.

**Stock** — what's on hand. Open a variant to see its full movement history: every
sale, hire, return and adjustment that ever touched it.

---

## Reports

Six, all exportable to CSV and printable to PDF.

| Report | Answers |
|---|---|
| **Sales** | What sold, by day, week, month, product, category or staff |
| **Deposits** | What you're holding, and for whom |
| **Utilisation** | How often each gown actually goes out — what to buy more of |
| **Valuation** | What the stock is worth |
| **Exceptions** | Oversells, variances, voids and overrides |
| **VAT** | VAT report — **currently off, as EBC is not VAT-registered** |

Reports default to the current month. Change the dates at the top.

> If a report says it's showing the first 500 of a larger number, narrow the date
> range. It is telling you the figures on screen don't cover everything — believe
> it, because a total that quietly excluded rows would be worse than useless.

---

## Hire settings

**Hire Settings** holds the hire policy and the damage/loss fee tiers.

**Damage fees have no default and never will.** Until you set them, the till
tells a cashier that fees are not configured and refuses to guess. That's
deliberate: an invented fee is worse than a visible gap, because it's charged to
a real customer and nobody notices it was made up.

**What's actually there right now (1 September 2026):**

- One **damaged** tier: *"torn acc" — R300 fixed*, created 26 August. The label
  suggests this was entered while trying the feature out rather than as real
  policy. A cashier will be offered it as a genuine charge, so review it and
  either correct it or remove it.
- **No "lost" tier at all.** A gown that never comes back cannot currently be
  charged for.

Setting these properly is on the outstanding list (`OPEN_QUESTIONS.md`, OQ10).

---

## Things worth understanding

**Nothing is ever edited or deleted.** Sales, payments, deposits and stock moves
are permanent. A mistake is corrected by adding a correcting entry — a void or a
refund — which leaves both the error and the fix visible. You cannot quietly tidy
up history, and neither can anyone else. That is the point.

**Stock counts are worked out, not typed.** Every movement is a recorded event and
the level is the sum of them. That's why the movement history always explains the
number.

**Gowns aren't tracked individually.** A customer hires "1 × Bachelor Gown, Size L"
and gets any gown from that bin. There are no barcodes or serial numbers, and
there is no per-item history — only per size and type.

**Deposits are a liability.** Say it once more, because it is the one that
corrupts every report if misread: money held, not money earned.

---

## Checking on things from your phone

The portal works on a phone. Tap the menu button, top left, for navigation. Wide
tables scroll sideways.

It is genuinely usable for signing in, seeing what needs attention, and acting on
it. It is **not** the place for bulk work — a catalogue import, a stocktake, a
long editing session belong on a laptop.
