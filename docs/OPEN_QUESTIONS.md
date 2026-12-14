# Open questions

Nothing here blocks the build. Each item is shown in the app as an explicit "to confirm" state, never
replaced by a guess. Tick and date an item when it is answered.

## To confirm with Sammy

- [ ] **OQ1 — Costs and pack sizes.** All 23 seed products are flagged "Needs checking". The supplier
      list was handwritten and its columns don't line up from _BG 88 Colour Gel_ down. She can confirm
      each in the app (Phase 1 product edit).
- [ ] **OQ2 — Missing sell prices.** Professional Strong File, both BG-157 French tip packs, Nail Deco
      2598-1, Variable Speed Rotary drill. They can't be sold until priced.
- [x] **OQ3 — Acrylic Brush pricing.** Answered 2026-12-13: single **$2.00**, **2 for $3.00**. The seed
      importer now rejects any multi-buy that is not cheaper than buying singles.
- [ ] **OQ4 — Exchange rate.** Placeholder 1 USD = R18.00. What rate does she use, and does she pay
      transport or duty on stock? (Extra costs are allocated to lines by value in Phase 2.)
- [ ] **OQ5 — Other currencies at the till.** Does she ever accept Rand or ZiG? v1 assumes USD only.
- [ ] **OQ6 — Logo.** Using the SB monogram placeholder until she supplies one.
- [ ] **OQ7 — 11 Dec purchase tally.** Written total R8,567, visible lines R4,870, page torn. Needed
      only if she wants it as opening stock; otherwise do a fresh opening count on day one.
- [ ] **OQ8 — Product count.** The brief says ~25 products; the list has 23. Any missing? (She can now
      add them herself: Stock → Add product.)
- [ ] **OQ11 — Receipt phone number.** Receipts show no phone until she enters it (More → Receipt
      details). Which number should customers see?
- [ ] **OQ12 — Refund method.** The app defaults a refund to the method that took the most money, and she
      can change it. Does she ever refund EcoCash payments in cash (or the reverse)? No change needed
      either way; it tells us whether the cash-up in Phase 3 must allow for it.
- [ ] **OQ14 — Cash float.** The cash-up expects only the cash taken from sales. Does she start the day
      with change in her purse? If so, she counts it out first (the app says so); a float field can be
      added if that's a nuisance.
- [ ] **OQ15 — Lay-by rules.** Is there a minimum deposit, a longest time to pay, and does she keep any of
      the deposit if a lay-by is cancelled? The app allows any deposit (even none), any due date, and asks
      her how much to give back on cancel, so it works either way; the answers only change the defaults.

- [ ] **OQ19 — Staff permissions not in the approved list.** Until you say otherwise: every role can
      sell, give discounts, take payments and do the cash-up; only the owner and a manager can void a
      sale, refund, cancel a lay-by or enter opening stock. Change any of these by telling us which role
      may do it (`packages/core/src/permissions.ts`).

## Technical

- [ ] **OQ9 — EAS project.** Needs `eas init` under the Gladman Expo account (`gladman-creative-designs`)
      to get Sammy's own project id before the first APK build. EBC's id was removed (ADR-002).
- [ ] **OQ10 — Android package id.** Set to `com.sammyboutique.pos` as instructed (no "s" after
      "sammy", unlike the slug `sammys-boutique`). Permanent once on the Play Store; confirm the spelling
      before the first release build.
- [x] **OQ13 — CSV files.** Approved 2026-12-13: `expo-file-system` added; exports are shared as `.csv`
      files.
- [ ] **OQ16 — Product photos.** The plan has photos uploaded to Supabase Storage. The app cannot take or
      pick a photo yet; that needs `expo-image-picker` (a new dependency, so it needs your approval).
      Until then `photo_path` stays empty and products show without pictures.
- [ ] **OQ17 — Whose Supabase account.** The plan says Sammy's own project. Create it in the Gladman
      Creative Designs organisation (you manage it) or in an organisation under Sammy's email (she owns the
      data and the bill)? Either works; moving a project between organisations later is possible.
- [ ] **OQ18 — Free-tier pause.** Supabase pauses a free project after about a week with no activity. The
      app syncs every few minutes while open, so normal use keeps it awake; after a long break, restore it
      from the Supabase dashboard (no data is lost, and the devices keep working offline meanwhile). Free
      tier has no daily server backups; the phone and tablet each hold a full copy. Paid tier ($25/month)
      only if that is not enough.
