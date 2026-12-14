import { colour, semantic } from "@sammys/ui";

/** Puts the shared design tokens on :root as CSS variables for Tailwind (index.css). */
export function applyTheme(root: HTMLElement = document.documentElement): void {
  for (const [name, value] of Object.entries(semantic)) {
    root.style.setProperty(`--sb-${name}`, value);
  }
  for (const status of ["success", "warning", "danger", "info"] as const) {
    for (const [part, value] of Object.entries(colour[status])) {
      root.style.setProperty(`--sb-${status}-${part}`, value);
    }
  }
}

/** Chart colours, straight from the tokens (Recharts takes colour strings). */
export const chartColours = {
  sales: semantic.primary,
  profit: semantic.secondary,
  grid: semantic.border,
  axis: semantic.textSecondary,
  mix: [semantic.primary, semantic.secondary, colour.success.solid, colour.warning.solid, colour.neutral[500]],
} as const;
