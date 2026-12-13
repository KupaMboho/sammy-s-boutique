# Claude Code Task Brief — Catalogue, Institution & Pricing Restructure (EBC Gowns POS)

> **How to use this file:** drop it into the repo root as `docs/briefs/catalogue-restructure.md`, then in Claude Code say:
> *"Read `docs/briefs/catalogue-restructure.md`. Work through Phase 0 only, then stop and show me the plan and the migration SQL before writing any application code."*
> Do not let it run all phases in one pass — the schema decisions in Phase 1 need sign-off before UI work starts.

---

## 1. Context — the system as it stands

Monorepo: React admin portal + React Native Android tablet POS + Supabase/Postgres. Shared logic in `packages/core`.

**Catalogue is three levels:**

```
categories                    Graduation Gowns, Caps, Court Bibs
   └─ products                "Bachelor Gown" — is_sellable, is_hireable, tax_class
        └─ product_variants   the actual sellable thing
```

`product_variants` is where everything real lives:

| Column | Meaning |
|---|---|
| `size` | 42, 44, L |
| `type` | the cut — Oxford, Cambridge |
| `fabric` | polyester, cashmere |
| `academic_level` | Bachelor, Legal |
| `colour` | Black |
| `sku`, `institution_id` | optional |

Base prices on the variant, all nullable integer cents: `sale_price_cents`, `hire_price_cents`, `deposit_cents`, `replacement_value_cents`.

A variant is one bin of identical gowns. No per-item tracking. `stock_levels` holds `qty_on_hand` / `on_hire` / `reserved`; `qty_available` is derived.

**Pricing = base, then override.** A branch overrides variant prices with a price list:

```
price_lists                   per store, optional institution, date range
   └─ price_list_items        one row per variant: sale / hire / deposit
                              UNIQUE (price_list_id, variant_id)
```

Resolution order in `packages/core/src/pricing.ts`:

1. Filter to the branch's lists that are active and in date
2. An institution's list beats the general one
3. A later `effective_from` beats an earlier one
4. Ties break on `id`, so the answer is always deterministic
5. Within the winning list, find the variant's row

**`null` and `0` mean different things.** `null` = not overridden, so the variant's own price stands. It does *not* mean "not sold here". `0` is a real price of zero. **Every change below must preserve this distinction — in the schema, in the importer, in the admin forms, and in the POS.**

---

## 2. What this change is for

Real supplier pricing sheets have arrived. They show that price is driven by **which institution the graduate is from**, not only by the variant. The same Bachelor degree gown in polyester is R800 whether you are at Wits or TUT — but the hoods, the trims, the cap rules, the faculty colours and the college belts all diverge, and the two supplier price sheets deliberately split the institutions into two groups.

So the system needs to:

1. Know institutions as first-class records, seeded with the real South African list, with an **"Other"** escape hatch at the POS for institutions not on the list (private colleges especially — there are several hundred DHET-registered ones and no practical exhaustive list).
2. Know **faculty colours per institution**, because the hood/tassel colour is a function of (institution, faculty) and staff currently look it up on a photocopied sheet.
3. Let one price list serve **a group of institutions**, not just one.
4. Handle **bulk tiers** (pre-school gowns discount from 10 units up) and **hire + refundable deposit** properly.
5. Expose every one of these fields in the **CSV import/export template**, in the **admin tables**, and — for the fields that affect price or that staff must choose at the till — in the **POS**.

Guiding rule for this whole task: **the admin table and the CSV template must be a true, complete reflection of what is actually in the database.** No hidden columns, no fields that exist in Postgres but are invisible in the UI, no CSV column that silently maps to nothing.

---

## 3. Reference data (transcribed from supplier sheets — treat as the source of truth for seeds)

Supplier on the sheets: **JME Holdings / The Gown Factory**, 120 End Street, Shop 28 End Mall, Doornfontein, JHB. Tel 011 402 0045, Cell 081 530 9851, info@thegownfactory.co.za, thegownfactory.co.za.

### 3.1 Institutions to seed

**Traditional universities (11)**

| # | Name | Abbrev |
|---|---|---|
| 1 | University of Cape Town | UCT |
| 2 | University of the Witwatersrand | Wits |
| 3 | Stellenbosch University | SU |
| 4 | University of Pretoria | UP |
| 5 | University of the Free State | UFS |
| 6 | Rhodes University | RU |
| 7 | University of Limpopo | UL |
| 8 | University of Fort Hare | UFH |
| 9 | North-West University | NWU |
| 10 | University of KwaZulu-Natal | UKZN |
| 11 | University of the Western Cape | UWC |

**Universities of technology (6)**

| # | Name | Abbrev |
|---|---|---|
| 12 | Tshwane University of Technology | TUT |
| 13 | Cape Peninsula University of Technology | CPUT |
| 14 | Durban University of Technology | DUT |
| 15 | Vaal University of Technology | VUT |
| 16 | Central University of Technology | CUT |
| 17 | Mangosuthu University of Technology | MUT |

**Comprehensive universities (9)**

| # | Name | Abbrev |
|---|---|---|
| 18 | University of South Africa | UNISA |
| 19 | University of Johannesburg | UJ |
| 20 | Nelson Mandela University | NMU |
| 21 | Walter Sisulu University | WSU |
| 22 | University of Venda | UNIVEN |
| 23 | University of Zululand | UNIZULU |
| 24 | Sol Plaatje University | SPU |
| 25 | University of Mpumalanga | UMP |
| 26 | Sefako Makgatho Health Sciences University | SMU |

**Private higher education & colleges (seed these, but the list is explicitly non-exhaustive)**

Vega School (The IIE) · Boston City Campus and Business College · Damelin · Rosebank College · Greenside Design Center · AFDA · Red & Yellow Creative School of Business · Varsity College (IIE) · CTI Education Group · Intec College · Lyceum College · MANCOSA · Richfield · Ekurhuleni college(s)

*MANCOSA, Richfield and Ekurhuleni are not on the user's typed list but appear on the supplier belt price sheet, so they need records.*

**Also needed as institution-like records** (they buy regalia but are not tertiary): pre-schools, churches, and cabin-crew training providers. Model these as institution `type` values rather than forcing them into "college".

### 3.2 Price group A — UNISA, UJ, WITS, UP, UFS, NWU

| Product | Polyester | Cashmere |
|---|---|---|
| Degree gown | R800.00 | R1 300.00 |
| Diploma gown | R700.00 | R1 200.00 |
| Cap with tassel | R300.00 | R350.00 |
| Diploma hood | R280.00 / R300.00 | R350.00 / R380.00 |
| Degree hood plain | R380.00 | R430.00 |
| Degree hood 1 cord | R400.00 | R450.00 |
| Degree hood 2 cords | R420.00 | R480.00 |
| Orange bib (UJ) | R500.00 | — |
| Masters sashes | R700.00 | — |
| Tassel only | R70.00 | — |

*Diploma hood has two prices stacked in one cell on the sheet with no label. Flag it, don't guess — see §11.*

### 3.3 Price group B — TUT, DUT, UL, KZN, UV, NMV, UCT

| Product | Polyester | Cashmere |
|---|---|---|
| Degree gown | R800.00 | R1 300.00 |
| Diploma gown | R700.00 | R1 200.00 |
| Cap with black tassel | R300.00 | R350.00 |
| Diploma hood | R430.00 | R450.00 |
| Degree hood | R480.00 | R500.00 |
| Masters hood, silver trimming | R500.00 | R550.00 |
| Doctoral gown with gold trimming | R650.00 | R700.00 |
| Doctoral gown | R2 000.00 | R2 300.00 |
| Doctoral with pipping | R2 600.00 | R2 900.00 |
| KZN only — gown | R800.00 | R1 300.00 |
| KZN only — cap | R300.00 | R350.00 |
| Doctoral gown with lining | R2 300.00 | R2 600.00 |
| Doctoral tam | R650.00 | — |
| Doctoral bonnet, velvet | R1 200.00 | — |

*Sheet header abbreviations "KZN", "UV" and "NMV" are ambiguous — see §11.*

### 3.4 Colleges — belts and sets

| Product | Price |
|---|---|
| Gown and cap — diploma | R1 000.00 |
| Gown and cap — degree | R1 100.00 |
| Rosebank belt | R450.00 |
| MANCOSA belt — diploma | R300.00 |
| MANCOSA belt — degree | R380.00 |
| MANCOSA belt — honours | R420.00 |
| Richfield belt | R420.00 |
| Damelin — diploma | R300.00 |
| Damelin — degree | R380.00 |
| Ekurhuleni belts | R300.00 |
| Cabin crew belts | R300.00 |

Note on the sheet: all other college belts range R300.00–R500.00 depending on design and qualification. Model that as a documented default range, not a magic price.

### 3.5 Pre-school gowns (sale, with bulk tier)

| Product | Unit | Bulk (10+) |
|---|---|---|
| Gown, cap and belt | R500.00 | R470.00 |
| Gown only | R300.00 | R270.00 |
| Cap only | R150.00 | R130.00 |
| Belt only | R80.00 | R70.00 |

Sheet note: bulk purchases from ten (10) upwards attract a bulk discount determined by quantity ordered. So R470/R270/R130/R70 is the **first** tier, and the schema must allow more tiers to be added without a migration.

### 3.6 Hire prices

| Product | Hire | "Refund" |
|---|---|---|
| Gown, cap and sash | R250.00 | R250.00 |
| Gown only | R250.00 *(handwritten over a printed R200.00)* | R250.00 |
| Cap only | R250.00 *(handwritten over R200.00)* | R250.00 |
| Sash only | R250.00 *(handwritten over R200.00)* | R250.00 |
| Church gown, other colours (negotiable) | R200.00 | R250.00 |
| Pre-school full set attire | R150.00 | R200.00 |

Working interpretation to implement: **hire price is charged and kept; "refund" is the refundable deposit taken at collection and returned on undamaged return.** That maps onto the existing `hire_price_cents` and `deposit_cents` with no new column. Confirm before seeding (§11) — pre-school shows a refund larger than the hire price, which only makes sense under this reading.

"Church gown, other colours" is flagged negotiable — the POS needs a price-override path with a reason code for that line, not a hardcoded discount.

### 3.7 Faculty colours

**North-West University (NWU)**

| Faculty | Colour |
|---|---|
| Theology | Purple |
| Engineering | Grey |
| Commerce | Orange |
| Health Science | Pink |
| Natural Science | Green |
| Humanities | Yellow |
| Law | Red |
| Education | Royal Blue |

**University of Cape Town (UCT)**

| Faculty | Colour |
|---|---|
| Science | Purple |
| Engineering | Green |
| Commerce | Yellow |
| Health Science | Red |
| Law | Old Gold |
| Social Sciences (Humanities) | Royal Blue |

**University of Johannesburg (UJ)**

| Faculty | Colour |
|---|---|
| Humanities | Adonis Blue (sky blue) |
| Engineering | White |
| Economic & Management Science (EMS) | Royal Blue |
| Health Science | Purple |
| Science | Old Gold (mustard) |
| Arts | Silver |
| Law | Red |
| Education | Honeybird Blue |

**University of Pretoria (UP)**

| Faculty | Colour |
|---|---|
| Humanities | Orange |
| Natural and Agricultural Sciences | Green (bottle green) |
| Law | Scarlet (red) |
| Theology | Purple |
| Economic and Management Sciences | Dark blue |
| Veterinary Science | Salmon (pink) |
| Education | Old gold |
| Health Sciences | Peacock blue (sky blue) |
| Engineering, Built Environment and Information Technology | Turquoise |

**Tshwane University of Technology (TUT)**

| Faculty | Colour |
|---|---|
| Engineering & the Built Environment | Sage Green |
| Management Science | Stewart Blue (dark royal blue) |
| Science | Adonis Blue (sky blue) |
| Information and Communication Technology | Dove Grey |
| Arts | Union Jack Red |
| Humanities | Maroon |
| Economic Sciences | Buttercup |

**Wits** does not use a flat faculty-colour table. Wits specifies a hood per qualification with British Colour Council codes. Store those as qualification-level rows, not faculty rows — see §3.8.

### 3.8 Regalia specifications per institution

These are the rules staff currently read off paper. They do not change price on their own, but they must be visible in admin and surfaced as read-only guidance at the POS once an institution + level is chosen.

**UCT**
- Degree gown: Oxford black
- Mortarboard: black with black binding, black tassel
- Degree hood: black body, continuous 20 mm ribbon on top, white lining
- Honours hood: black, two continuous 20 mm ribbons, white lining
- PhD gown: red Oxford gown, black velvet bonnet
- PhD hood: red degree style, black lining

**UJ**
- Uses both Oxford and Cambridge gowns (black)
- Cap with an **orange** tassel
- Diploma hood: black body, V-shaped college colour front
- Advanced diploma hood: black body, V-shaped college front with black stripe
- Degree hood: simple-shaped black with college-colour Petersham ribbon (UNISA style)
- Honours hood: degree hood with 1 mm black line on the black body (like UP honours design)

**UP**
- Bachelor's: black Cambridge gown; flat square black beret, tassel in faculty colour; grey hood with 7,5 cm edging in faculty colour
- Bachelor of Divinity / Bachelor of Education: as bachelor's, hood with 2 cm edge in base material
- Diplomas & certificates: black Cambridge gown; flat square black beret with black tassel; 12 cm wide hood band in cashmere in faculty colours, V-form neck piece with 5 cm grey strip in the centre
- Honours: black gown as bachelor's (Cambridge design); beret tassel in faculty colour; hood as bachelor's but hemmed with a 2 cm band of base material (like UJ honours design)
- Master's: black Cambridge gown; beret tassel in faculty colour; black hood lined in faculty colour with 7,5 cm border in faculty colour
- Doctorate: ruby Cambridge gown with 15 cm band in faculty colour on the front panel; ruby Utrecht beret with tassel in faculty colour; maroon Oxford-model hood lined in faculty colour with 7,5 cm border in faculty colour

**TUT** — Oxford and Cambridge gowns.

**Wits** — "Oxford gowns only." Bachelors' and masters' gowns follow the Oxford MA pattern (black). PhD gown is plain scarlet, London pattern, open sleeves, sleeve button on cord in white. Hood colour codes follow the British Colour Council Standard Colour Dictionary (1934 and 1951 ed.); black is 220 and is omitted from descriptions. Edging is 6 cm wide, a narrow stripe 2 cm, bordering cord 34 mm diameter.

Wits hood specs to seed as free-text per qualification (store the qualification code, the spec string, and the BCC codes referenced):

- *Commerce:* BCom black edged olive-green (78) · BComHons + narrow silver stripe (153) · MCom olive-green edged black · DCom olive-green edged black lined white (1) · BAcc black edged olive-green bordered silver cord (153) · BEconSc black edged emerald green (213) · BEconScHons + narrow silver stripe (153) · MEconSc emerald green edged black · DEconSc emerald green edged black lined white (1)
- *Law:* BProc black edged lavender (228) with narrow white stripe (1) · LLB lavender edged black · LLM lavender edged white · LLD lavender edged black lined white (1)
- *Management:* MBA sky green (101) edged black · MM sky green edged black with narrow gold stripe (11 4)
- *Engineering:* BSc(Eng) black edged crimson (240) · BEngSc(BME) black edged crimson with narrow blue stripe (147) on neck and silver cord (153) on edge · MSc(Eng) crimson edged black · MEng crimson edged black bordered silver cord · DSc(Eng) crimson edged black lined white (1) · DEng crimson edged blue (147) lined white (1)
- *Built environment:* BSc(URP), BSc(Property Studies), BArch, BAS, BAS(Hons), MArch, DArch, DSc(Arch), BSc(QS), MSc(QS), DSc(QS), BSc(TRP), MSc(TRP), MEP/MUD, MSc(DP), D(TRP), DSc(TRP), BSc(Building), MSc(Building), DSc(Building) — all crimson (240) based with varying stripes and cords
- *Health sciences:* MB BCh black edged silver (153) · MSc(Med) royal blue (197) edged silver · MMed (clinical) silver edged scarlet (209) · DSc(Med) silver edged black lined white · BSc(Physiotherapy), MSc(Physiotherapy), BNurs, MSc(Nursing), BSc(OT), MSc(OT), BSc(Lab Med), BPharm, MPharm, MFamMed, MPubHealth, MPH, BDS, BSc(Oral Biology), MSc(Dent), MDent, DSc(Dent)
- *Humanities/Arts:* BA black edged light gold (11 3) · BA(Education) + narrow maroon stripe (38) · BA(Fine Arts)(Education) · BAHons and four-year Arts degrees · BA(Social Work) · MA and MA variants · DLitt · BMus · BMus(Education) · MMus · DMus
- *Education:* BPrimaryEd, BPhysEd, BEd, BEdHons, MEd, DEd — black/maroon (38) with light gold facing (11 3)
- *Science:* BSc black edged royal blue (197) · BSc(Education) + narrow maroon stripe (38) · BScHons + narrow silver stripe (153) · MSc royal blue edged black · DSc royal blue edged black lined white (1)
- *All faculties:* PhD scarlet (209) lined white (1), black felt cap with red cord and red tassels · Senior doctorate gown scarlet with 16 cm gold satin facing down each side in front, sleeve button and cord in gold; black velvet cap with gold cord and tassels
- *Undergraduate diplomas and certificates:* plain black stuff gown, Oxford scholar's pattern

Full source scans are in the attached photos; **do not invent specs for institutions not listed above** — leave those rows empty and let admin fill them in.

---

## 4. Target schema

Write these as numbered, reversible Supabase migrations. One concern per migration. Every new table gets RLS policies consistent with the existing tables — mirror whatever `products` / `price_lists` already do; do not invent a new permission model.

### 4.1 `institutions`

```
id                uuid pk
name              text not null
short_name        text            -- UCT, Wits, TUT
type              enum('traditional_university','university_of_technology',
                       'comprehensive_university','private_college','tvet',
                       'school','preschool','church','other') not null
price_group_id    uuid null fk -> institution_price_groups(id)
is_custom         boolean not null default false   -- created via POS "Other"
is_active         boolean not null default true
notes             text
created_at, updated_at, created_by
```
- Case-insensitive unique index on `name`.
- Case-insensitive unique index on `short_name` where not null.
- If `institution_id` already exists on `product_variants` / `price_lists` as a free-text or unmanaged column, this migration must reconcile it — see §8.

### 4.2 `institution_price_groups`

```
id, code, name, description, is_active, created_at, updated_at
```
Seed: `GROUP_A` (UNISA, UJ, Wits, UP, UFS, NWU), `GROUP_B` (TUT, DUT, UL, UKZN, UNIVEN, NMU, UCT), `COLLEGES`, `PRESCHOOL`, `CHURCH`.

### 4.3 `faculties`

```
id, institution_id fk not null, name text not null,
colour_name text, colour_hex text null, notes text,
is_active, created_at, updated_at
UNIQUE (institution_id, lower(name))
```
`colour_hex` is nullable on purpose — "Adonis Blue", "Honeybird Blue" and "Buttercup" are trade colour names with no agreed hex. Store the name as authoritative and let admin optionally attach a swatch. **Never derive a hex automatically from the name.**

### 4.4 `institution_regalia_specs`

```
id, institution_id fk, academic_level enum null, garment_type enum null,
qualification_code text null,        -- 'BCom', 'LLB', 'MB BCh' for Wits-style rows
spec_text text not null,
colour_codes text null,              -- '78, 153' BCC references
source text null,                    -- 'JME/The Gown Factory sheet, 2026'
created_at, updated_at
```
Free-text by design. These are guidance for staff, not a rules engine. Do not try to parse them.

### 4.5 `product_variants` — new and changed columns

Add:

| Column | Type | Notes |
|---|---|---|
| `garment_type` | enum | `gown`, `cap`, `hood`, `sash`, `belt`, `bib`, `tassel`, `bonnet`, `tam`, `stole`, `set` |
| `hood_style` | enum null | `plain`, `one_cord`, `two_cords`, `v_shape`, `petersham` |
| `trim` | enum null | `none`, `silver`, `gold`, `pipping`, `lined` |
| `faculty_id` | uuid null fk | for made-to-order faculty-coloured items |
| `is_made_to_order` | boolean default false | |
| `is_stock_tracked` | boolean default true | |

Widen existing enums (do **not** replace — add values, keep old ones valid):
- `academic_level`: add `preschool`, `certificate`, `diploma`, `advanced_diploma`, `degree`, `honours`, `masters`, `doctoral`. Keep `Bachelor` and `Legal` working; map them in a data migration and keep the old labels as deprecated aliases until §8 confirms nothing reads them.
- `fabric`: add `velvet`, `satin`.
- `type` (cut): add `Utrecht`, `London`, `none`.

**A design point to raise with the user before you build it, not after:** a hood is a made-to-order item whose colour is a function of (institution, faculty, qualification). Creating one stocked variant per institution × faculty × level × fabric × size explodes into thousands of rows that will never carry stock. Recommend instead: stocked variants stay physical bins (garment type + size + fabric + cut + colour), and the institution/faculty/qualification selections made at the till are captured on the **order line**, not the variant. `is_made_to_order` + `is_stock_tracked` exist for exactly this. Put this recommendation in the Phase 0 plan with the row-count estimate both ways, and wait for a decision.

### 4.6 `order_lines` (or equivalent) — new columns

```
institution_id      uuid null fk
faculty_id          uuid null fk
academic_level      enum null
resolved_colour     text null       -- snapshot of the faculty colour at time of sale
custom_institution_name text null   -- only when "Other" was used and no record created
```
Snapshot the colour. If admin later corrects a faculty colour, historical orders must not silently change.

### 4.7 `price_list_scopes`

Replaces the single `price_lists.institution_id` with something that can target a group.

```
id, price_list_id fk not null,
scope_type enum('global','institution_group','institution') not null,
scope_id uuid null,        -- null for global; group id; institution id
UNIQUE (price_list_id, scope_type, scope_id)
```
Keep `price_lists.institution_id` in place for one release, backfilled into a `scope_type='institution'` row, and mark it deprecated in a comment. Remove it in a follow-up migration only once nothing reads it.

### 4.8 `price_list_item_tiers`

```
id, price_list_item_id fk not null,
min_qty integer not null check (min_qty >= 1),
sale_price_cents integer null,
created_at, updated_at
UNIQUE (price_list_item_id, min_qty)
```
Highest `min_qty` that is `<= line quantity` wins. `null` here means the same as everywhere else: not overridden.

---

## 5. Pricing resolution — changes to `packages/core/src/pricing.ts`

The current contract stays. Extend it, don't rewrite it.

New signature takes an optional `institutionId` alongside the existing branch and date inputs.

Resolution order becomes:

1. Filter to the branch's price lists that are active and in date — unchanged.
2. **Specificity, most specific first:**
   1. list scoped to this exact `institution_id`
   2. list scoped to an `institution_group` that this institution belongs to
   3. `global` list
   A more specific scope always beats a less specific one, regardless of date.
3. A later `effective_from` beats an earlier one — unchanged, applied within a specificity tier.
4. Ties break on `id` — unchanged. The function stays deterministic and pure.
5. Within the winning list, find the variant's row — unchanged.
6. **New:** if the line quantity matches a tier in `price_list_item_tiers`, the tier's `sale_price_cents` replaces the item's `sale_price_cents`. A `null` tier price falls through to the item price, which falls through to the variant price.
7. `null` = not overridden, `0` = a real zero price. **Unchanged and non-negotiable.** Add explicit tests asserting this at every new fallthrough point.

Return an explanation object alongside the price — which list won, which scope tier, which qty tier, and whether the value came from the tier, the item, or the variant. The admin needs to show this, and it makes the tests readable.

No institution supplied at the till → skip step 2.i and 2.ii, fall to global. Do not throw.

---

## 6. CSV templates

One template per entity. Each must:

- Have a header row whose column names map **1:1 to database columns** — same names, same order as the admin table.
- Ship with a downloadable blank template and a filled example, generated from the schema so they can't drift.
- Support **export → edit → re-import** round trip losslessly.
- Upsert idempotently on a documented natural key.
- Run as a **dry run first**, showing a row-by-row diff (create / update / no-change / error) before anything is written.
- Report errors per row with the row number and the offending column; never partially apply a file.

**Money and null handling — state this in the template's first comment row and enforce it in the parser:**

- Price columns are decimal rands, two places, e.g. `800.00`. The importer converts to integer cents. Reject anything that isn't parseable rather than coercing.
- **An empty cell means `NULL` — "not overridden".**
- **A literal `0` or `0.00` means a real price of zero.**
- There is no third state. Do not let a spreadsheet's empty-string-vs-null quirks blur these; trim and test explicitly.

### 6.1 `institutions.csv`
`name, short_name, type, price_group_code, is_active, notes`

### 6.2 `faculties.csv`
`institution_short_name, faculty_name, colour_name, colour_hex, is_active, notes`

### 6.3 `regalia_specs.csv`
`institution_short_name, academic_level, garment_type, qualification_code, spec_text, colour_codes, source`

### 6.4 `products.csv`
`category_name, product_name, is_sellable, is_hireable, tax_class, is_active, description`

### 6.5 `product_variants.csv`
`sku, category_name, product_name, garment_type, academic_level, size, type, fabric, colour, hood_style, trim, institution_short_name, faculty_name, is_made_to_order, is_stock_tracked, is_sellable, is_hireable, sale_price, hire_price, deposit, replacement_value, qty_on_hand, is_active, notes`

Natural key: `sku` when present, otherwise the full attribute tuple (`product_name` + `garment_type` + `size` + `type` + `fabric` + `colour` + `academic_level` + `institution_short_name`). Document which one fired for each row in the dry-run diff.

### 6.6 `price_list_items.csv`
`price_list_name, branch_code, scope_type, scope_value, effective_from, effective_to, sku, sale_price, hire_price, deposit`

`scope_value` is a group code, an institution short name, or blank for global.

### 6.7 `price_list_item_tiers.csv`
`price_list_name, sku, min_qty, sale_price`

### 6.8 `stock_levels.csv`
`sku, branch_code, qty_on_hand, qty_reserved, qty_on_hire`

`qty_available` is derived and must be **excluded from import** and **included in export as read-only**, clearly marked.

---

## 7. Admin portal

Consistent with the modern SaaS commerce dashboard direction already underway — grouped icon sidebar, top command bar, dense tables. Don't introduce a second visual language.

**New sections**

- **Institutions** — table with name, short name, type, price group, faculty count, variant count, active. Create/edit drawer. A merge action for duplicates created by POS "Other" entries, which will happen.
- **Faculties** — nested under an institution, or a flat table filterable by institution. Colour name as text plus an optional swatch. Bulk paste-in for seeding a new institution's faculty list.
- **Regalia specs** — per institution, grouped by academic level, free-text editor.
- **Price groups** — CRUD, with membership management and a warning when moving an institution between groups that shows how many price lists would change behaviour.

**Changed sections**

- **Catalogue table** must show every variant column added in §4.5, with column show/hide, saved views, and server-side filtering by institution, faculty, garment type, academic level, fabric, size, made-to-order.
- **Price list editor** gains scope selection (global / group / institution) and a tier editor per item. Show, per row, the effective price and where it came from — reuse the explanation object from §5.
- **Import/export centre** — one place, all templates from §6, dry-run diff, downloadable error report.

**Non-negotiable:** every column that exists on the table exists in the admin UI, and the admin UI shows null distinctly from zero. Render `null` as a muted "—" with a tooltip reading "not overridden — uses variant price", and `0` as `R0.00`. Never render both as blank.

---

## 8. POS (React Native, Android tablet)

Only surface what affects price or what staff must capture. Everything else stays in admin.

**Sale flow additions**

1. **Institution picker** — searchable, grouped by type, recently used pinned to the top. Tablet-friendly: large touch targets, keyboard search, no tiny dropdown.
2. **"Other" option** — free-text institution name. On confirm, either create an `institutions` row with `is_custom = true` and `type = 'other'`, or store the string on the order line via `custom_institution_name`. Recommend creating the record so pricing and reporting work, and flagging it in admin for review/merge. Ask before implementing — see §11.
3. **Faculty picker** — filtered to the chosen institution, shown only when the selected product is faculty-coloured. Auto-fills the colour and shows it read-only on the line. If the institution has no faculties captured, allow a manual colour entry and flag the order for admin follow-up.
4. **Academic level, fabric, size, cut** — selectors driven by what variants actually exist, so staff can't build an unsellable combination.
5. **Live price** with a small "why this price" affordance showing the winning list and scope. Staff get asked this at the counter constantly and currently have to phone someone.
6. **Bulk tier feedback** — when quantity crosses a tier, show the new unit price and the saving clearly. Don't apply it silently.
7. **Regalia spec panel** — read-only, collapsible, shows the §3.8 spec text for the chosen institution and level.

**Hire flow additions**

- Show hire price and refundable deposit as separate lines, both visible to the customer.
- Record the deposit against the hire, and release it on return, adjusted for damage/loss against `replacement_value_cents`.
- Price-override path with a mandatory reason code, for the negotiable church gowns.

**Made-to-order lines** must not decrement `qty_on_hand`. Route them to whatever fulfilment/order-queue state already exists, or flag that none exists.

---

## 9. Migration and backfill

1. Create tables and enums; no data movement yet.
2. Seed `institution_price_groups`, `institutions`, `faculties`, `institution_regalia_specs` from §3.
3. Reconcile any existing `institution_id` values on `product_variants` and `price_lists` against the new `institutions` table. If existing values are free text or reference a different table, produce a mapping report **for review** — do not auto-match on fuzzy string similarity.
4. Backfill `price_list_scopes` from `price_lists.institution_id` (or `global` where null).
5. Map legacy `academic_level` values onto the widened enum. Keep a `legacy_academic_level` column for one release so nothing is lost.
6. Backfill `garment_type` from category/product names where it's unambiguous; leave it null and produce a to-fix report where it isn't. Do not guess.
7. Create the Group A and Group B price lists per branch from §3.2 and §3.3, plus the colleges, pre-school and hire lists.

Every migration reversible. Nothing destructive in this phase — no column drops, no enum value removals. Those go in a separate follow-up PR once the new path is running in production.

---

## 10. Tests

- Pricing resolution: exact institution beats group beats global; date ordering within a tier; id tie-break determinism; missing institution falls through cleanly.
- `null` vs `0` at every fallthrough — tier → item → variant. Assert that `0` survives and is never treated as absent. This is the single most likely regression in the whole change.
- Quantity tiers: below first tier, exactly at a tier boundary, above the highest tier, tier with a null price.
- CSV round trip: export → re-import → zero diff, for every template.
- CSV importer: empty cell → null, `0` → zero, malformed money → row error, duplicate natural key → single upsert.
- Institution merge does not orphan variants, price list items or historical order lines.
- Order-line colour snapshot is immutable when the faculty colour is later edited.
- Made-to-order sale does not move stock.

---

## 11. Confirm these before writing seed data — do not guess

Flag each of these back to me with your Phase 0 plan.

1. **Sheet abbreviations.** Price group B's header reads "TUT, DUT, UL, KZN, UV, NMV, UCT". Reading these as UKZN, UNIVEN and NMU is an inference, not a fact — "UV" could equally be Vaal, and "NMV" could be the old NMMU. Confirm all three.
2. **Diploma hood, two prices.** Group A lists R280.00/R300.00 polyester and R350.00/R380.00 cashmere stacked in one cell with no labels. What distinguishes them?
3. **"Refund" column.** Confirm it is the refundable deposit, not a second price or a buy-back.
4. **Handwritten hire amendments.** Gown only / cap only / sash only show a printed R200.00 struck through and R250.00 written in. Confirm R250.00 is current.
5. **VAT.** Are these sheet prices inclusive or exclusive? It changes `tax_class` handling on every seeded row.
6. **Supplier cost vs retail.** These look like The Gown Factory's prices to EBC. Are they the sell price, or the cost that a margin gets applied to? If they're cost, the schema needs a cost field this brief hasn't specified.
7. **"Other" institution.** Create a real `institutions` record flagged for review, or store only a string on the order line?
8. **Variant explosion.** The §4.5 recommendation — decide before Phase 1.
9. **Bulk tiers beyond the first.** The sheet says the discount is "determined by quantity ordered" above 10. Are there real tiers at 25, 50, 100, or is 10+ the only one in practice?
10. **Colleges without a listed belt price.** Default to the R300–R500 range as a prompt for manual entry, or leave the price null and block the sale until entered?

---

## 12. Phases — stop at the end of each

- **Phase 0** — Read the codebase. Produce: current-state notes on `pricing.ts`, the catalogue tables and the existing `institution_id` usage; the §4.5 recommendation with row-count estimates; answers needed from §11; a migration plan. **No code.**
- **Phase 1** — Migrations and seed data. Reversible, reviewed, run against a branch database first.
- **Phase 2** — `packages/core` pricing changes plus the full test suite from §10. Green before moving on.
- **Phase 3** — CSV import/export engine and templates, with dry-run diff.
- **Phase 4** — Admin portal UI.
- **Phase 5** — POS UI.

Each phase is its own PR with a description of what changed and what to test manually.

---

## 13. Standing constraints

- Do not change the meaning of `null` vs `0` anywhere.
- Do not remove enum values or drop columns in this change set.
- Do not fuzzy-match institution names during migration.
- Do not invent regalia specs, faculty colours or prices that aren't in §3. Empty is correct where the data isn't known.
- Keep `pricing.ts` pure and deterministic.
- Match existing code conventions, RLS patterns and folder structure rather than introducing new ones.
- Prefer additive migrations and feature-flagged UI over big-bang cutovers.
