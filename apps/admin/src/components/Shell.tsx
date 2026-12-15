import { ROLE_LABELS, type Permission, can, formatRate } from "@sammys/core";
import { useQueryClient } from "@tanstack/react-query";
import { Link, Outlet } from "@tanstack/react-router";
import { KeyRound, LogOut, Menu, X } from "lucide-react";
import { type ReactNode, useState } from "react";
import { signOut, useAuth } from "../lib/auth";
import { useTable } from "../lib/data";
import { navFor } from "../lib/nav";
import type { Settings } from "../lib/rows";
import { isLive } from "../lib/rows";
import { Empty } from "./ui";

const NAV_LINK =
  "flex min-h-12 items-center gap-3 rounded-xl px-4 text-sm font-medium text-side-muted hover:bg-side-raised hover:text-side-ink";
const NAV_ACTIVE = { className: "bg-side-active text-side-ink hover:bg-side-active" };

/** The round logo mark, like a salon's stamp. */
function LogoBadge({ name }: { readonly name: string }) {
  const [first, ...rest] = name.split(" ");
  return (
    <div className="mx-auto flex h-28 w-28 flex-col items-center justify-center rounded-full border-2 border-side-line bg-side-raised text-center">
      <span className="font-display text-xl leading-tight text-side-ink">{first}</span>
      {rest.length > 0 && (
        <span className="mt-1 border-t border-side-line px-2 pt-1 text-[0.65rem] tracking-[0.25em] text-side-muted uppercase">
          {rest.join(" ")}
        </span>
      )}
    </div>
  );
}

export function Shell() {
  const { membership, session } = useAuth();
  const client = useQueryClient();
  const settings = useTable<Settings>("settings");
  const [menuOpen, setMenuOpen] = useState(false);
  if (!membership) return null;
  const items = navFor(membership.role);
  const shop = settings.data?.find(isLive);
  const name = shop?.business_name ?? "Sammy's Boutique";
  const close = () => setMenuOpen(false);

  return (
    <div className="flex min-h-full flex-col lg:flex-row">
      <aside className="bg-side text-side-ink lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col">
        <div className="flex items-center justify-between p-4 lg:hidden">
          <span className="font-display text-xl">{name}</span>
          <button
            type="button"
            className="flex h-12 w-12 items-center justify-center rounded-full hover:bg-side-raised"
            aria-expanded={menuOpen}
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            onClick={() => setMenuOpen((o) => !o)}
          >
            {menuOpen ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
          </button>
        </div>
        <div className={`${menuOpen ? "flex" : "hidden"} flex-1 flex-col overflow-y-auto px-4 pb-4 lg:flex lg:pt-8`}>
          <div className="hidden lg:block">
            <LogoBadge name={name} />
          </div>
          <nav className="mt-6 space-y-1" aria-label="Main">
            {items.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                onClick={close}
                activeOptions={{ exact: item.to === "/" }}
                className={NAV_LINK}
                activeProps={NAV_ACTIVE}
              >
                <item.icon aria-hidden="true" size={20} strokeWidth={1.75} />
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="mt-auto pt-6">
            {shop && (
              <div className="rounded-2xl border border-side-line bg-side-raised p-4 text-center">
                <p className="font-display text-base">Exchange rate</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">R{formatRate(shop.default_zar_per_usd_e4)}</p>
                <p className="text-xs text-side-muted">per US$ for new purchases</p>
                {can(membership.role, "manage_settings") && (
                  <Link
                    to="/settings"
                    onClick={close}
                    className="mt-3 inline-flex min-h-10 items-center rounded-full bg-side-active px-4 text-sm font-semibold text-side-ink"
                  >
                    Update rate
                  </Link>
                )}
              </div>
            )}
            {!membership.serverHasRoles && (
              <p className="mt-3 rounded-xl bg-side-raised p-3 text-xs text-side-muted">
                Staff roles are not on the server yet. Only the owner's login works until it is updated.
              </p>
            )}
            <p className="mt-4 truncate px-1 text-xs text-side-muted">
              {session?.user.email} · {ROLE_LABELS[membership.role]}
            </p>
            <Link to="/account" onClick={close} className={`${NAV_LINK} mt-1`} activeProps={NAV_ACTIVE}>
              <KeyRound aria-hidden="true" size={20} strokeWidth={1.75} />
              My password
            </Link>
            <button
              type="button"
              className={`${NAV_LINK} w-full`}
              onClick={() => {
                void signOut().then(() => client.clear());
              }}
            >
              <LogOut aria-hidden="true" size={20} strokeWidth={1.75} />
              Sign out
            </button>
          </div>
        </div>
      </aside>
      <main className="min-w-0 flex-1 bg-gradient-to-br from-page via-raised to-mist p-4 sm:p-6 lg:p-10">
        <div className="mx-auto max-w-7xl">
          <Outlet />
        </div>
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
