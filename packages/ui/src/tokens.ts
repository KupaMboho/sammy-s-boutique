/**
 * Design tokens, shared by the admin portal (web) and the POS (native).
 *
 * Palette is derived from EBC Gowns' own assets (media/ebc_banner.png, OQ19) — the
 * deep navy and gold the shop already uses on its signage — rather than a generic
 * SaaS indigo. Academic regalia is formal and celebratory; the UI should read that way.
 *
 * No component may hard-code a hex value or a magic spacing number (CLAUDE.md).
 */

export const colour = {
  /** Primary navy, sampled from the banner wordmark and footer bar. */
  navy: {
    50: "#EFF7FA",
    100: "#D6E8F1",
    200: "#AECFE1",
    300: "#7FB0CC",
    400: "#4A85AE",
    500: "#12547F",
    600: "#0F4A72",
    700: "#0C3B5C",
    800: "#092C45",
    900: "#061D2E",
  },
  /** Gold accent from "WEAR YOUR SUCCESS" — used sparingly, for celebration and emphasis. */
  gold: {
    50: "#FEF8E7",
    100: "#FCEDBF",
    200: "#F9DD84",
    300: "#F5CB49",
    400: "#EFBB22",
    500: "#E8A317",
    600: "#C48512",
    700: "#94640E",
    800: "#6B4809",
    900: "#3F2A05",
  },
  neutral: {
    0: "#FFFFFF",
    50: "#F7F9FA",
    100: "#EDF1F3",
    200: "#DCE3E7",
    300: "#BCC7CE",
    400: "#8E9DA8",
    500: "#697A86",
    600: "#4F5D67",
    700: "#3A454D",
    800: "#252D33",
    900: "#12171A",
  },
  /**
   * Status colours. Colour is never the only signal — every status that uses these
   * also carries an icon or a text label (BRIEF §9, accessibility).
   */
  success: { bg: "#E6F4EA", fg: "#1B5E33", border: "#A8D5B8" },
  warning: { bg: "#FDF3E2", fg: "#7A4E0B", border: "#F0CE94" },
  danger: { bg: "#FCEBEA", fg: "#8C1D18", border: "#F0B4B0" },
  info: { bg: "#E7F1F8", fg: "#0C3B5C", border: "#AECFE1" },
  /** Offline is a first-class state, not an error — it gets its own neutral-slate treatment. */
  offline: { bg: "#EEF0F2", fg: "#3A454D", border: "#BCC7CE" },
} as const;

export const semantic = {
  background: colour.neutral[50],
  surface: colour.neutral[0],
  surfaceSunken: colour.neutral[100],
  border: colour.neutral[200],
  textPrimary: colour.neutral[900],
  textSecondary: colour.neutral[600],
  textInverse: colour.neutral[0],
  primary: colour.navy[500],
  primaryHover: colour.navy[600],
  primaryText: colour.neutral[0],
  accent: colour.gold[500],
  focusRing: colour.navy[400],
} as const;

/** 8px spacing system. Values are px numbers so native and web can both consume them. */
export const space = {
  none: 0,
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
  sm: 4,
  md: 8,
  lg: 12,
  xl: 16,
  full: 9999,
} as const;

/**
 * A genuine type scale, not five arbitrary sizes. `display` exists for the two things
 * a cashier reads from arm's length: the order total and the change due.
 */
export const fontSize = {
  xs: 12,
  sm: 14,
  base: 16,
  lg: 18,
  xl: 20,
  "2xl": 24,
  "3xl": 30,
  "4xl": 36,
  display: 48,
} as const;

export const fontWeight = {
  regular: "400",
  medium: "500",
  semibold: "600",
  bold: "700",
} as const;

export const lineHeight = {
  tight: 1.2,
  normal: 1.5,
  relaxed: 1.7,
} as const;

/**
 * Minimum tap targets. The POS numbers are the binding constraint on the phone
 * layout (DECISIONS.md ADR-006) — fingers, not styluses, sometimes in a hurry.
 */
export const tapTarget = {
  /** Admin/web minimum. */
  web: 44,
  /** POS sell-screen minimum (BRIEF §9). */
  pos: 56,
  /** POS primary actions — Checkout, Complete Sale, tender buttons. */
  posPrimary: 64,
} as const;

/** Breakpoint at which the POS switches from the phone layout to the tablet layout. */
export const breakpoint = {
  posTablet: 600,
  adminMd: 768,
  adminLg: 1024,
  adminXl: 1280,
} as const;

export const elevation = {
  none: "none",
  sm: "0 1px 2px rgba(6, 29, 46, 0.06)",
  md: "0 2px 8px rgba(6, 29, 46, 0.08)",
  lg: "0 8px 24px rgba(6, 29, 46, 0.12)",
} as const;

/** Undo over confirm: a 5-second toast beats a modal on every action (BRIEF §9). */
export const duration = {
  instant: 100,
  fast: 150,
  normal: 250,
  undoToast: 5000,
} as const;

export const locale = {
  tag: "en-ZA",
  currency: "ZAR",
  timezone: "Africa/Johannesburg",
} as const;
