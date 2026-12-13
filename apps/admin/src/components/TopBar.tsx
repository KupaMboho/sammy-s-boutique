import { useMemo, useState } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { LogOut, Menu, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { BranchSwitcher } from "./BranchSwitcher";
import { useAuth } from "../lib/auth";
import { supabase } from "../lib/supabase";
import { NAV_ITEMS } from "../lib/navigation";

/** Sub-routes NAV_ITEMS doesn't cover (report tabs, detail-as-modal routes) —
 * kept here rather than duplicated into Shell's nav list, since only the
 * breadcrumb needs this level of granularity. */
const ROUTE_LABELS: Record<string, string> = {
  "/": "Dashboard",
  "/categories": "Categories",
  "/products": "Products",
  "/products/$productId": "Product variants",
  "/stock": "Stock",
  "/stock/$variantId": "Movement history",
  "/hires": "Hires",
  "/hires/$agreementId": "Hire agreement",
  "/reservations": "Reservations",
  "/orders": "Orders",
  "/reports/sales": "Sales report",
  "/reports/deposits": "Deposits report",
  "/reports/utilisation": "Utilisation report",
  "/reports/valuation": "Valuation report",
  "/reports/exceptions": "Exceptions report",
  "/reports/vat": "VAT report",
  "/hire-settings": "Hire Settings",
  "/import": "CSV Import",
};

function initials(email: string | undefined): string {
  if (!email) return "?";
  const name = email.split("@")[0] ?? "";
  const parts = name.split(/[._-]/).filter(Boolean);
  const letters = parts.length > 1 ? [parts[0]?.[0], parts[1]?.[0]] : [name[0]];
  return letters.filter(Boolean).join("").toUpperCase() || "?";
}

export function TopBar({ onOpenMenu }: { readonly onOpenMenu: () => void }) {
  const { session, role, signOut } = useAuth();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);

  const routeId = useRouterState({ select: (state) => state.matches.at(-1)?.routeId ?? "/" });
  const pageLabel = ROUTE_LABELS[routeId] ?? "Sammy's Boutique";

  const connection = useQuery({
    queryKey: ["topbar", "connection"],
    queryFn: async () => {
      const { error } = await supabase.from("stores").select("id").limit(1);
      if (error) throw error;
      return true;
    },
    refetchInterval: 60_000,
  });

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length === 0) return [];
    return NAV_ITEMS.filter((item) => item.label.toLowerCase().includes(q)).slice(0, 6);
  }, [query]);

  function jumpTo(to: string) {
    setQuery("");
    setSearchFocused(false);
    void navigate({ to });
  }

  return (
    <header className="flex items-center gap-sm border-b border-border bg-card px-md py-sm lg:gap-md lg:px-lg">
      <button
        type="button"
        onClick={onOpenMenu}
        aria-label="Open menu"
        // 44px square: the tap target has to survive a thumb in a car park,
        // and it is the only way to navigate at this width.
        className="-ml-xs flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
      >
        <Menu size={20} />
      </button>

      {/* The leading holding-company crumb is the sidebar's job on a phone, and the
          current page is already the header — so only the page name survives. */}
      <Breadcrumb className="min-w-0">
        <BreadcrumbList className="flex-nowrap">
          <BreadcrumbItem className="hidden sm:flex">Sammy's Boutique</BreadcrumbItem>
          <BreadcrumbSeparator className="hidden sm:block" />
          <BreadcrumbItem className="min-w-0">
            <BreadcrumbPage className="truncate">{pageLabel}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <BranchSwitcher />

      {/* Online is the unremarkable case, so on a phone it stays out of the way;
          offline is the one worth the space, and keeps its label at every size. */}
      {connection.isSuccess && (
        <Badge variant="success" className="hidden shrink-0 gap-xs sm:flex">
          <span className="h-1.5 w-1.5 rounded-full bg-success-fg" />
          Online
        </Badge>
      )}
      {connection.isError && (
        <Badge variant="destructive" className="shrink-0 gap-xs">
          <span className="h-1.5 w-1.5 rounded-full bg-danger-fg" />
          Offline
        </Badge>
      )}

      {/* Page search is a keyboard convenience; the drawer is the phone's way
          around, so this reappears once there is room for it. */}
      <div className="relative ml-auto hidden w-72 md:block">
        <Search className="pointer-events-none absolute left-sm top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => setSearchFocused(true)}
          onBlur={() => setTimeout(() => setSearchFocused(false), 150)}
          placeholder="Search pages..."
          className="pl-2xl"
        />
        {searchFocused && matches.length > 0 && (
          <div className="absolute left-0 right-0 top-full z-50 mt-xs overflow-hidden rounded-md border border-border bg-popover shadow-md">
            {matches.map((item) => (
              <button
                key={item.to}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => jumpTo(item.to)}
                className="flex w-full items-center gap-sm px-sm py-sm text-left text-sm text-popover-foreground hover:bg-accent"
              >
                <item.icon size={16} className="text-muted-foreground" />
                {item.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Was a caption under the sidebar logo. It labels the whole portal, not
          the nav, so it belongs with the account controls at the right-hand end
          of the header rather than sitting on top of the first nav section.

          It carries the ml-auto that pushes this group right when the search
          box is hidden (below md); above md the search already claims that, so
          this drops back to md:ml-0 and the trigger below no longer needs it. */}
      <span className="ml-auto shrink-0 text-xs font-medium uppercase tracking-wide text-muted-foreground md:ml-0">
        Admin
      </span>

      <DropdownMenu>
        <DropdownMenuTrigger className="ml-xs flex shrink-0 items-center gap-sm rounded-md p-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
          <Avatar className="h-8 w-8">
            <AvatarFallback className="text-xs">{initials(session?.user.email)}</AvatarFallback>
          </Avatar>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel>
            <p className="truncate text-sm font-normal">{session?.user.email}</p>
            <p className="text-xs capitalize text-muted-foreground">{role ?? "unknown role"}</p>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => void signOut()}>
            <LogOut size={16} className="mr-xs" />
            Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}
