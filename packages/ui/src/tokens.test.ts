import { describe, expect, it } from "vitest";
import { AA_LARGE, AA_NORMAL, contrastRatio } from "./contrast";
import { admin, colour, semantic, tapTarget } from "./tokens";

/** Every pairing the app actually renders text in. Add a row when you add a pairing. */
const TEXT_PAIRS: ReadonlyArray<readonly [string, string, string]> = [
  ["ink on background", semantic.textPrimary, semantic.background],
  ["ink on surface", semantic.textPrimary, semantic.surface],
  ["secondary text on background", semantic.textSecondary, semantic.background],
  ["secondary text on surface", semantic.textSecondary, semantic.surface],
  ["white on primary", semantic.primaryText, semantic.primary],
  ["white on primary pressed", semantic.primaryText, semantic.primaryPressed],
  ["white on plum", semantic.secondaryText, semantic.secondary],
  ["text on blush", semantic.onPrimarySoft, semantic.primarySoft],
  ["ink on blush", semantic.textPrimary, semantic.primarySoft],
  ["primary link on background", semantic.primary, semantic.background],
  ["success text", colour.success.fg, colour.success.bg],
  ["warning text", colour.warning.fg, colour.warning.bg],
  ["danger text", colour.danger.fg, colour.danger.bg],
  ["info text", colour.info.fg, colour.info.bg],
  ["offline text", colour.offline.fg, colour.offline.bg],
  ["white on danger", colour.neutral[0], colour.danger.solid],
  ["white on success", colour.neutral[0], colour.success.solid],
  ["error text on background (form fields)", colour.danger.fg, semantic.background],
  ["secondary text on blush (pressed rows)", semantic.textSecondary, semantic.primarySoft],
  ["plum heading on white (PDF receipt)", colour.plum[500], colour.neutral[0]],
  ["muted text on white (PDF receipt)", colour.neutral[600], colour.neutral[0]],
];

describe("colour contrast (WCAG AA)", () => {
  it.each(TEXT_PAIRS)("%s passes 4.5:1", (_label, fg, bg) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(AA_NORMAL);
  });

  // WCAG 1.4.11: chart bars are graphics and need 3:1 against the card they sit on.
  it.each([
    ["sales bars on card", semantic.primary, semantic.surfaceRaised],
    ["sales bars on surface", semantic.primary, semantic.surface],
    ["refund bars on card", colour.danger.solid, semantic.surfaceRaised],
    ["refund bars on surface", colour.danger.solid, semantic.surface],
    // Admin website (apps/admin/src/lib/theme.ts): profit bars and the payment-mix ring.
    ["profit bars on card", semantic.secondary, semantic.surfaceRaised],
    ["payment mix: success on card", colour.success.solid, semantic.surfaceRaised],
    ["payment mix: warning on card", colour.warning.solid, semantic.surfaceRaised],
    ["payment mix: neutral on card", colour.neutral[500], semantic.surfaceRaised],
  ])("%s pass 3:1 (dashboard chart)", (_label, fg, bg) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(AA_LARGE);
  });

  // Admin website, warm style (apps/admin).
  it.each([
    ["ink on blush-cream page", semantic.textPrimary, admin.page],
    ["secondary text on blush-cream page", semantic.textSecondary, admin.page],
    ["white on plum sidebar", admin.sidebarText, admin.sidebar],
    ["muted text on plum sidebar", admin.sidebarMuted, admin.sidebar],
    ["white on sidebar card", admin.sidebarText, admin.sidebarRaised],
    ["muted text on sidebar card", admin.sidebarMuted, admin.sidebarRaised],
    ["white on active menu item", admin.sidebarText, admin.sidebarActive],
    ["up arrow text on card", admin.up, semantic.surfaceRaised],
    ["up arrow text on blush-cream page", admin.up, admin.page],
    ["down arrow text on blush-cream page", admin.down, admin.page],
    ["secondary text on the page gradient's plum end", semantic.textSecondary, colour.plum[50]],
    ["tagline link on blush-cream page", semantic.onPrimarySoft, admin.page],
    ["down arrow text on card", admin.down, semantic.surfaceRaised],
  ])("%s passes 4.5:1 (admin)", (_label, fg, bg) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(AA_NORMAL);
  });

  it.each<[string, string, string]>([
    ["stat icon on its badge", admin.iconInk, admin.iconBadge],
    ...admin.ring.map((c, i): [string, string, string] => [`payment ring segment ${i + 1} on card`, c, semantic.surfaceRaised]),
  ])("%s passes 3:1 (admin graphics)", (_label, fg, bg) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(AA_LARGE);
  });

  it("brand pink on blush is at least large-text AA (used for icons only)", () => {
    expect(contrastRatio(semantic.primary, semantic.primarySoft)).toBeGreaterThanOrEqual(AA_LARGE);
  });

  it("computes the known extremes", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contrastRatio("#FFFFFF", "#FFFFFF")).toBeCloseTo(1, 5);
  });
});

describe("tap targets", () => {
  it("are at least 48px", () => {
    expect(tapTarget.min).toBeGreaterThanOrEqual(48);
    expect(tapTarget.primary).toBeGreaterThanOrEqual(tapTarget.min);
  });
});
