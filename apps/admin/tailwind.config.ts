import type { Config } from "tailwindcss";
import animate from "tailwindcss-animate";
import { colour, elevation, fontSize, radius, space } from "@sammys/ui/tokens";

/**
 * Tailwind reads its palette/spacing/radius straight from @sammys/ui's tokens, so a
 * component can never introduce a raw hex value or a magic spacing number that
 * bypasses the shared design system (CLAUDE.md conventions).
 *
 * The `hsl(var(--x))` entries below are shadcn/ui's semantic colour classes
 * (bg-primary, text-muted-foreground, ...) — the CSS variables themselves live
 * in src/index.css, generated from these same tokens' hex values, not a second
 * palette. Both colour systems coexist: existing `bg-navy-500`-style classes
 * keep working everywhere they're already used.
 */
export default {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        navy: colour.navy,
        gold: colour.gold,
        neutral: colour.neutral,
        success: colour.success,
        warning: colour.warning,
        danger: colour.danger,
        info: colour.info,
        offline: colour.offline,
        // Each semantic colour repeats its `:root` value from index.css as a
        // CSS-variable fallback, because an unresolved variable fails far worse
        // than it looks: `hsl(var(--card))` with no `--card` is an *invalid*
        // value, so the whole declaration is dropped and the element paints
        // transparent rather than defaulting to anything sensible.
        //
        // That is not hypothetical. An incomplete `pnpm install` left Tailwind
        // without lib/css/preflight.css; `@layer base` then failed to emit, and
        // the `:root` block declaring these variables lives in that layer. Every
        // dialog rendered see-through — border, radius and shadow intact, since
        // those utilities reference no variable — with page content showing
        // through the card.
        //
        // Fixing the install fixed the cause. These fallbacks mean the next
        // toolchain accident degrades to an un-themed surface instead of an
        // invisible one.
        background: "hsl(var(--background, 200 23% 97%))",
        foreground: "hsl(var(--foreground, 203 18% 9%))",
        card: {
          DEFAULT: "hsl(var(--card, 0 0% 100%))",
          foreground: "hsl(var(--card-foreground, 203 18% 9%))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover, 0 0% 100%))",
          foreground: "hsl(var(--popover-foreground, 203 18% 9%))",
        },
        primary: {
          DEFAULT: "hsl(var(--primary, 204 75% 28%))",
          foreground: "hsl(var(--primary-foreground, 0 0% 100%))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary, 200 20% 94%))",
          foreground: "hsl(var(--secondary-foreground, 203 18% 9%))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted, 200 20% 94%))",
          foreground: "hsl(var(--muted-foreground, 205 12% 47%))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent, 200 20% 94%))",
          foreground: "hsl(var(--accent-foreground, 203 18% 9%))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive, 3 71% 32%))",
          foreground: "hsl(var(--destructive-foreground, 0 0% 100%))",
        },
        border: "hsl(var(--border, 202 19% 88%))",
        input: "hsl(var(--input, 202 19% 88%))",
        ring: "hsl(var(--ring, 205 40% 49%))",
      },
      spacing: Object.fromEntries(Object.entries(space).map(([key, value]) => [key, `${value}px`])),
      borderRadius: Object.fromEntries(Object.entries(radius).map(([key, value]) => [key, `${value}px`])),
      fontSize: Object.fromEntries(Object.entries(fontSize).map(([key, value]) => [key, `${value}px`])),
      boxShadow: elevation,
    },
  },
  plugins: [animate],
} satisfies Config;
