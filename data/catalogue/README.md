# Catalogue data — transcribed from EBC's supplier price sheets

These are the real prices, confirmed by the owner on 2026-09-02 as **retail — what the graduate pays**
(OQ31). They are import files, not seed data: nothing loads them automatically, and nothing in the app
reads them at runtime. You import them through the admin portal's import centre, which shows a dry-run
diff before anything is written.

`packages/core/src/catalogueData.test.ts` checks every file against its template on each build, so a typo
fails CI rather than failing halfway through an import.

## Import order

The files depend on each other, so load them in order. Each import is a dry run first — read the diff,
then apply.

| # | File | Rows | Depends on |
|---|---|---|---|
| 1 | `01-products.csv` | 30 | Categories must exist |
| 2 | `02-product-variants.csv` | 50 | Products |
| 3 | `03-price-list-items.csv` | 32 | Variants (by SKU) |
| 4 | `04-price-list-item-tiers.csv` | 4 | Price list items |

Institutions, faculties, regalia specs and price groups are already in the database — they were loaded by
migration in Phase 1, because they are shared reference data rather than this branch's catalogue.

## How the prices are arranged

**A price that is the same everywhere sits on the variant.** Degree gown polyester is R800.00 on both the
group A and the group B sheet, so it is the variant's own price and no list mentions it. One figure, one
place to change it.

**A price that differs by institution sits on a price list.** Hoods are the main case: a diploma hood is
R280.00 for a UNISA graduate and R430.00 for a TUT graduate. Both lists carry that SKU, scoped to their
group, and the resolver picks the right one from who the customer is.

**The pre-school bulk list carries no prices at all — only quantity breaks.** Its four rows have an empty
`sale_price`, which means "not overridden", so a single pre-school gown costs the variant's R300.00. At ten
or more the tier applies and it becomes R270.00. This is the null-versus-zero rule doing real work: an
empty cell falls through, and a `0` would have made them free.

## Deliberately not filled in

Each of these is a real gap, left empty rather than guessed. Empty is correct where the data isn't known —
the portal shows an explicit "not configured" state instead of a plausible wrong number.

**Sizes.** The supplier sheets price a garment by type and fabric, never by size: a polyester degree gown
is R800.00 whatever size it is. So every variant here has a blank `size`. That is faithful to the sheets,
but it means **stock is currently tracked per garment, not per size** — one bin for "Degree Gown,
Polyester" rather than one per size. Before the first stock count, EBC needs to decide whether to split
each of these into sized variants. Pricing will not change when they do; the size is a stock question, not
a price question.

**Replacement values.** Blank on every row. This is what a lost hire garment is charged at, so hire
settlement cannot fully calculate a loss until they are set. The sheets do not carry them.

**Reorder points.** Blank, so low-stock warnings will not fire until EBC sets them per variant.

**Other college belts.** The sheet says the rest range R300.00–R500.00 "depending on design and
qualification". That is a range, not a price, so only the eight belts with a stated figure are here.
Adding one at a made-up R400.00 would be a price nobody agreed to.

**Doctoral gown with gold trimming (R650.00 / R700.00).** Left out entirely — see OQ32(d). The sheet lists
it between "Masters hood, silver trimming" at R500.00 and "Doctoral gown" at R2 000.00. A doctoral gown at
R650.00 alongside the same gown at R2 000.00 is a contradiction; read as a *hood* with gold trimming it
fits its neighbours exactly. Guessing wrong either way lets a R2 000.00 gown leave the shop for R650.00,
so it stays out until confirmed.

**"KZN only" rows.** The group B sheet lists a KZN-only gown at R800.00/R1 300.00 and cap at
R300.00/R350.00. Those are the same figures as the general rows, so they need no separate entry — they are
the sheet restating the standard price, not a different one.

**Group B's degree hood does not split by cords.** Group A prices plain, one-cord and two-cord hoods
separately (R380/R400/R420); group B lists one "Degree hood" at R480.00. All three cord variants therefore
carry group B's single price, because that is what the sheet charges regardless of cords.

## Hire is its own set of variants

The hire sheet prices "Gown only" at R250.00 flat, with no fabric or level breakdown. Rather than putting
that on the sale variants — which would say a R2 900.00 cashmere doctoral gown hires for R250.00 — the
hire items are their own variants in a `Hire` category, at the grain the sheet actually uses.

This assumes EBC keeps a hire fleet separate from sale stock, which is normal in this trade but has not
been confirmed. If the same physical garments are both sold and hired, these need merging into the sale
variants and the hire prices need a level breakdown.

The `Refund` column on that sheet is the **refundable deposit** (OQ32b, confirmed 2026-09-02), so it loads
into `deposit` and not into any price. It is a liability, never revenue.

**Church gowns are negotiable.** `Hire Church Gown` carries R200.00 as its listed price, but the sheet
marks it negotiable — the cashier uses the manager price-override path with a reason code, not a discount.
