const { colour, fontSize, radius, space } = require("@sammys/ui/tokens");

/**
 * Same token source as apps/admin/tailwind.config.ts — the sell screen and the
 * admin portal share one design system, per @sammys/ui's charter.
 */
module.exports = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  presets: [require("nativewind/preset")],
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
      },
      spacing: Object.fromEntries(Object.entries(space).map(([key, value]) => [key, `${value}px`])),
      borderRadius: Object.fromEntries(Object.entries(radius).map(([key, value]) => [key, `${value}px`])),
      fontSize: Object.fromEntries(Object.entries(fontSize).map(([key, value]) => [key, `${value}px`])),
    },
  },
  plugins: [],
};
