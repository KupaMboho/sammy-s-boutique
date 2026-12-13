# Open questions

Nothing here blocks the build. Each item is shown in the app as an explicit "to confirm" state, never
replaced by a guess. Tick and date an item when it is answered.

## To confirm with Sammy

- [ ] **OQ1 — Costs and pack sizes.** All 23 seed products are flagged "Needs checking". The supplier
      list was handwritten and its columns don't line up from _BG 88 Colour Gel_ down. She can confirm
      each in the app (Phase 1 product edit).
- [ ] **OQ2 — Missing sell prices.** Professional Strong File, both BG-157 French tip packs, Nail Deco
      2598-1, Variable Speed Rotary drill. They can't be sold until priced.
- [ ] **OQ3 — Acrylic Brush pricing.** Answered 2026-12-13: single brush **$2.00**, and the list says
      **2 for $1.00**. As entered, two brushes cost less than one ($1.00 vs $2.00). Please confirm the
      multi-buy price (perhaps 2 for $3.00?). Seeded as given and flagged.
- [ ] **OQ4 — Exchange rate.** Placeholder 1 USD = R18.00. What rate does she use, and does she pay
      transport or duty on stock? (Extra costs are allocated to lines by value in Phase 2.)
- [ ] **OQ5 — Other currencies at the till.** Does she ever accept Rand or ZiG? v1 assumes USD only.
- [ ] **OQ6 — Logo.** Using the SB monogram placeholder until she supplies one.
- [ ] **OQ7 — 11 Dec purchase tally.** Written total R8,567, visible lines R4,870, page torn. Needed
      only if she wants it as opening stock; otherwise do a fresh opening count on day one.
- [ ] **OQ8 — Product count.** The brief says ~25 products; the list has 23. Any missing?

## Technical

- [ ] **OQ9 — EAS project.** Needs `eas init` under the Gladman Expo account (`gladman-creative-designs`)
      to get Sammy's own project id before the first APK build. EBC's id was removed (ADR-002).
- [ ] **OQ10 — Android package id.** Set to `com.sammyboutique.pos` as instructed (no "s" after
      "sammy", unlike the slug `sammys-boutique`). Permanent once on the Play Store; confirm the spelling
      before the first release build.
