import { NAV_SECTIONS } from "./navigation";

const STORAGE_KEY = "sammys.nav.openSections";

/** Which nav item a path belongs to. "/reports/sales" and "/reports/vat" are both Reports. */
export function isNavItemActive(to: string, pathname: string): boolean {
  if (to === "/") return pathname === "/";
  const root = `/${to.split("/").filter(Boolean)[0] ?? ""}`;
  return pathname === root || pathname.startsWith(`${root}/`);
}

/** The section containing the current route, so it can be opened on arrival. */
export function sectionForPath(pathname: string): string | null {
  const section = NAV_SECTIONS.find((s) => s.items.some((item) => isNavItemActive(item.to, pathname)));
  return section?.label ?? null;
}

/**
 * Which groups the user last left open.
 *
 * Persisted because a sidebar that forgets is worse than one that never
 * collapsed: someone working through Catalogue all morning should not reopen it
 * on every page. Wrapped because localStorage throws outright in a private
 * window, and a nav that cannot render is a worse failure than one that starts
 * shut.
 */
export function readOpenSections(): Record<string, boolean> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === null) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return {};
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter(([, v]) => typeof v === "boolean"),
    ) as Record<string, boolean>;
  } catch {
    return {};
  }
}

export function writeOpenSections(value: Record<string, boolean>): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    // A remembered preference is not worth breaking navigation over.
  }
}
