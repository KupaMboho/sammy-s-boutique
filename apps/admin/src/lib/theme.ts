import { admin, colour, semantic } from "@sammys/ui";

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
  for (const [name, value] of Object.entries(admin)) {
    if (typeof value === "string") root.style.setProperty(`--sb-admin-${name}`, value);
  }
  // Soft tints for gradients and hover states.
  root.style.setProperty("--sb-fuchsia-100", colour.fuchsia[100]);
  root.style.setProperty("--sb-plum-50", colour.plum[50]);
  root.style.setProperty("--sb-plum-900", colour.plum[900]);
}

/** Chart colours, straight from the tokens (Recharts takes colour strings). */
export const chartColours = {
  sales: semantic.primary,
  profit: semantic.secondary,
  grid: semantic.border,
  axis: semantic.textSecondary,
  ring: admin.ring,
  heat: admin.heat,
} as const;
