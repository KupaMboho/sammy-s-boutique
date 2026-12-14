import { ROLE_LABELS, type Permission, can } from "@sammys/core";
import { useQueryClient } from "@tanstack/react-query";
import { Link, Outlet } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";
import { signOut, useAuth } from "../lib/auth";
import { navFor } from "../lib/nav";
import { Button, Empty } from "./ui";

export function Shell() {
  const { membership, session } = useAuth();
  const client = useQueryClient();
  const [menuOpen, setMenuOpen] = useState(false);
  if (!membership) return null;
  const items = navFor(membership.role);

  return (
    <div className="flex min-h-full flex-col md:flex-row">
      <aside className="border-b border-line bg-raised md:w-60 md:shrink-0 md:border-r md:border-b-0">
        <div className="flex items-center justify-between p-4">
          <div>
            <p className="text-lg font-bold text-plum">Sammy's Boutique</p>
            <p className="text-xs text-muted">
              {session?.user.email} · {ROLE_LABELS[membership.role]}
            </p>
          </div>
          <Button
            kind="secondary"
            className="md:hidden"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((o) => !o)}
          >
            Menu
          </Button>
        </div>
        <nav className={`${menuOpen ? "block" : "hidden"} px-2 pb-4 md:block`} aria-label="Main">
          {items.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              onClick={() => setMenuOpen(false)}
              activeOptions={{ exact: item.to === "/" }}
              className="flex min-h-12 items-center rounded-lg px-3 text-sm font-medium text-ink hover:bg-surface"
              activeProps={{ className: "bg-primary-soft text-on-primary-soft" }}
            >
              {item.label}
            </Link>
          ))}
          <Link
            to="/account"
            onClick={() => setMenuOpen(false)}
            className="mt-4 flex min-h-12 items-center rounded-lg px-3 text-sm font-medium text-ink hover:bg-surface"
            activeProps={{ className: "bg-primary-soft text-on-primary-soft" }}
          >
            My password
          </Link>
          <Button
            kind="quiet"
            className="w-full justify-start"
            onClick={() => {
              void signOut().then(() => client.clear());
            }}
          >
            Sign out
          </Button>
        </nav>
        {!membership.serverHasRoles && (
          <p className="mx-4 mb-4 rounded-lg bg-warning-bg p-2 text-xs text-warning-fg">
            The server does not have staff roles yet. Only the owner's login works until it is updated.
          </p>
        )}
      </aside>
      <main className="min-w-0 flex-1 p-4 md:p-8">
        <Outlet />
      </main>
    </div>
  );
}

/** Shows the page only to roles that have the permission. */
export function Guard({
  permission,
  children,
}: {
  readonly permission: Permission;
  readonly children: ReactNode;
}) {
  const { membership } = useAuth();
  if (!can(membership?.role, permission)) {
    return <Empty>Your role does not include this page. Ask the owner if you need it.</Empty>;
  }
  return <>{children}</>;
}
