/**
 * Design tokens for Sammy's Boutique. Light theme first; dark mode later swaps the
 * `semantic` map, never the components.
 *
 * Feel: premium, feminine, clean. Fuchsia for action, plum for structure, generous
 * white space, big clear numbers. No component may hard-code a hex value or a magic
 * spacing number (CLAUDE.md). Every text/background pair in `semantic` is checked
 * for WCAG AA contrast in tokens.test.ts.
 */

export const colour = {
  /** Brand primary. White text on it is ~6.5:1. */
  fuchsia: {
    50: "#FDF1F6",
    100: "#F9D3E2", // Blush, "primary soft"
    200: "#F2A9C6",
    300: "#E973A2",
    400: "#DF4A86",
    500: "#D6246E",
    600: "#B81D5E",
    700: "#93184B",
    800: "#6E1238",
    900: "#4A0C26",
  },
  /** Royal Plum, the secondary. Headers, selected states, charts. */
  plum: {
    50: "#F4EEF9",
    100: "#E3D4F0",
    200: "#C6A9E1",
    300: "#A27BCD",
    400: "#7E50B0",
    500: "#5B2A86",
    600: "#4D2372",
    700: "#3E1C5C",
    800: "#2E1545",
    900: "#1F0E2E",
  },
  neutral: {
    0: "#FFFFFF",
    50: "#FAF6F8", // surfaces
    100: "#F2ECEF",
    200: "#E4DADF",
    300: "#C9BCC3",
    400: "#9E8F97",
    500: "#75666E",
    600: "#5A4D54",
    700: "#40363B",
    800: "#2A2327",
    900: "#141414", // ink
  },
  /**
   * Status colours. Colour is never the only signal: every status also carries an
   * icon or a text label.
   */
  /** Brand success #2E7D5B for fills; a touch darker as text on its tint (AA). */
  success: { bg: "#E5F3EC", fg: "#28704F", solid: "#2E7D5B", border: "#A9D5C0" },
  warning: { bg: "#FDF3E2", fg: "#7A4E0B", solid: "#B26A00", border: "#F0CE94" },
  danger: { bg: "#FBE9E9", fg: "#C62828", solid: "#C62828", border: "#F1B3B3" },
  info: { bg: "#F4EEF9", fg: "#5B2A86", solid: "#5B2A86", border: "#C6A9E1" },
  /** Offline is a normal state, not an error: calm neutral, never red. */
  offline: { bg: "#F2ECEF", fg: "#40363B", solid: "#75666E", border: "#C9BCC3" },
} as const;

export const semantic = {
  background: colour.neutral[0],
  surface: colour.neutral[50],
  surfaceRaised: colour.neutral[0],
  border: colour.neutral[200],
  borderStrong: colour.neutral[300],
  textPrimary: colour.neutral[900],
  textSecondary: colour.neutral[600],
  textInverse: colour.neutral[0],
  primary: colour.fuchsia[500],
  primaryPressed: colour.fuchsia[600],
  primarySoft: colour.fuchsia[100],
  /** Text on primarySoft. Fuchsia-700 rather than 500 for comfortable small-text contrast. */
  onPrimarySoft: colour.fuchsia[700],
  primaryText: colour.neutral[0],
  secondary: colour.plum[500],
  secondaryText: colour.neutral[0],
  focusRing: colour.plum[400],
} as const;

/** 4px base spacing scale. Values are px numbers for React Native. */
export const space = {
  none: 0,
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  "2xl": 48,
  "3xl": 64,
} as const;

export const radius = {
  none: 0,
  sm: 6,
  md: 8,
  /** Cards. The brief's 12px. */
  card: 12,
  lg: 16,
  full: 9999,
} as const;

/** Type scale. `display` is for totals and change due, read at arm's length. */
export const fontSize = {
  xs: 12,
  sm: 14,
  base: 16,
  lg: 18,
  xl: 20,
  "2xl": 24,
  "3xl": 30,
  "4xl": 36,
  display: 44,
} as const;

export const fontWeight = {
  regular: "400",
  medium: "500",
  semibold: "600",
  bold: "700",
} as const;

export const lineHeight = {
  tight: 1.2,
  normal: 1.45,
  relaxed: 1.6,
} as const;

/** Minimum tap targets for one-handed use on a phone. */
export const tapTarget = {
  /** Everything tappable. */
  min: 48,
  /** Primary actions: Pay, Complete sale, PIN keys. */
  primary: 64,
} as const;

/** Width at which the app switches to the tablet split view (catalogue | cart). */
export const breakpoint = {
  tablet: 600,
  wideTablet: 900,
} as const;

export const duration = {
  instant: 100,
  fast: 150,
  normal: 250,
  toast: 4000,
} as const;

/** Sammy sells in USD in Zimbabwe; supplier costs are ZAR. */
export const locale = {
  currency: "USD",
  supplierCurrency: "ZAR",
  timezone: "Africa/Harare",
} as const;

/**
 * The admin website's warm style (approved 2026-12-15): brand colours on a
 * blush-cream page with a deep plum sidebar.
 */
export const admin = {
  /** Page background, behind the white cards. */
  page: colour.fuchsia[50],
  sidebar: colour.plum[800],
  /** Cards and the badge ring inside the sidebar. */
  sidebarRaised: colour.plum[700],
  /** Decorative edge only: nothing is told apart by it. */
  sidebarBorder: colour.plum[600],
  sidebarText: colour.neutral[0],
  sidebarMuted: colour.plum[100],
  /** The current page in the menu: white on brand pink. */
  sidebarActive: colour.fuchsia[500],
  /** Round icon badges on the stat cards. */
  iconBadge: colour.fuchsia[50],
  iconInk: colour.fuchsia[600],
  /** Up and down arrows on the stat cards. */
  up: colour.success.fg,
  down: colour.danger.fg,
  /** Payment-mix ring, darkest first. */
  ring: [colour.plum[700], colour.fuchsia[600], colour.plum[400], colour.fuchsia[400], colour.neutral[500]],
  /** Selling-days dots, from no sales to the best days. */
  heat: [colour.neutral[200], colour.fuchsia[200], colour.fuchsia[400], colour.fuchsia[600], colour.plum[700]],
} as const;
