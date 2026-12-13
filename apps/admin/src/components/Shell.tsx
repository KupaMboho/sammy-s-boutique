import ebcLogo from "../assets/ebc-logo.png";
import { useEffect, useState } from "react";
import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";
import { NAV_SECTIONS } from "../lib/navigation";
import { readOpenSections, sectionForPath, writeOpenSections } from "../lib/navSections";
import { TopBar } from "./TopBar";
import { useBranchLogo } from "../lib/useBranchLogo";

/**
 * Two layouts, one nav.
 *
 * The portal was built for a laptop (BRIEF §7.2), but an owner on the road
 * needs to sign in and deal with whatever is asking for attention — see
 * ADR-014. At `lg` and up the sidebar is a static column exactly as before; on
 * anything narrower it becomes an off-canvas drawer, because a fixed 240px rail
 * eats two thirds of a phone screen before any content is drawn.
 *
 * The nav list itself is rendered once and shared by both, so a route added to
 * NAV_SECTIONS can never appear on one and not the other.
 */
/** One definition, so a group header and a link inside it cannot drift apart. */
const NAV_LINK =
  "flex items-center gap-sm rounded-md px-sm py-sm text-left text-sm font-medium text-navy-100 transition-colors hover:bg-navy-800 hover:text-neutral-0";
const NAV_LINK_ACTIVE = { className: "!bg-navy-700 !text-neutral-0" };

export function Shell() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const branchLogo = useBranchLogo();
  const [openSections, setOpenSections] = useState<Record<string, boolean>>(readOpenSections);
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  // Navigating is the drawer's natural dismissal — leaving it covering the page
  // you just asked for would make every tap a two-step.
  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  // Arriving somewhere opens its group. Without this, following a link from the
  // top-bar search or a bookmark leaves the sidebar showing no sign of where you
  // are — the active item is inside a group that is shut.
  const activeSection = sectionForPath(pathname);
  useEffect(() => {
    if (activeSection === null) return;
    setOpenSections((prev) => {
      if (prev[activeSection] === true) return prev;
      const next = { ...prev, [activeSection]: true };
      writeOpenSections(next);
      return next;
    });
  }, [activeSection]);

  function toggleSection(label: string): void {
    setOpenSections((prev) => {
      const next = { ...prev, [label]: !(prev[label] ?? false) };
      writeOpenSections(next);
      return next;
    });
  }

  return (
    <div className="flex h-screen">
      {/* Scrim. Only mounted while open, so it can never swallow taps on desktop. */}
      {drawerOpen && (
        <button
          type="button"
          aria-label="Close menu"
          onClick={() => setDrawerOpen(false)}
          className="fixed inset-0 z-40 bg-neutral-900/40 lg:hidden"
        />
      )}

      <nav
        className={`fixed inset-y-0 left-0 z-50 flex w-60 flex-col gap-lg overflow-y-auto bg-navy-900 p-md text-neutral-0 transition-transform duration-200 lg:static lg:z-auto lg:translate-x-0 ${
          drawerOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="px-sm py-md">
          {/* The branch you are actually in, not a bundled mark.
          
              This was the EBC GOWNS image for everyone, so a manager at THE
              GOWN FACTORY spent the day looking at another shop's brand. Each
              branch carries its own logo on its own row.
          
              The group mark is the fallback for an owner on "All branches",
              where no single shop's brand is the right answer — and for a
              branch that has not uploaded one yet. */}
          <img
            src={branchLogo ?? ebcLogo}
            alt={branchLogo === null ? "Sammy's Boutique" : "Branch logo"}
            className="h-8 w-auto max-w-[168px] object-contain"
          />
        </div>
        <div className="flex flex-col gap-xs">
          {NAV_SECTIONS.map((section) => {
            // A disclosure around one destination is just an extra click.
            if (section.items.length === 1) {
              const item = section.items[0]!;
              return (
                <Link key={item.to} to={item.to} className={NAV_LINK} activeProps={NAV_LINK_ACTIVE} activeOptions={{ exact: item.to === "/" }}>
                  <item.icon size={18} className="shrink-0" />
                  <span>{item.label}</span>
                </Link>
              );
            }

            const open = openSections[section.label] ?? false;
            const panelId = `nav-${section.label.toLowerCase()}`;
            return (
              <div key={section.label}>
                <button
                  type="button"
                  onClick={() => toggleSection(section.label)}
                  aria-expanded={open}
                  aria-controls={panelId}
                  className={`${NAV_LINK} w-full justify-between`}
                >
                  <span className="flex items-center gap-sm">
                    <section.icon size={18} className="shrink-0" />
                    <span>{section.label}</span>
                  </span>
                  <ChevronDown
                    size={16}
                    className={`shrink-0 text-navy-300 transition-transform duration-150 ${open ? "rotate-180" : ""}`}
                  />
                </button>

                {/* Unmounted rather than hidden, so a shut group's links are not
                    reachable by tab. */}
                {open && (
                  <div id={panelId} className="mt-xs flex flex-col gap-xs">
                    {section.items.map((item) => (
                      <Link
                        key={item.to}
                        to={item.to}
                        className={`${NAV_LINK} pl-xl`}
                        activeProps={NAV_LINK_ACTIVE}
                        activeOptions={{ exact: item.to === "/" }}
                      >
                        <item.icon size={16} className="shrink-0" />
                        <span>{item.label}</span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </nav>

      {/* min-w-0 lets the scrolling table containers inside actually shrink —
          without it a wide table stretches this column and the whole page
          scrolls sideways instead of the table. */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopBar onOpenMenu={() => setDrawerOpen(true)} />
        <main className="flex-1 overflow-y-auto bg-background p-md lg:p-xl">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
