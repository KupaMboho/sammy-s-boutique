import { useQuery } from "@tanstack/react-query";
import { Building2, Check, ChevronDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "../lib/auth";
import { getActiveStoreId, rememberActiveStoreOwner, setActiveStoreId } from "../lib/activeStore";
import { supabase } from "../lib/supabase";

interface StoreRow {
  readonly id: string;
  readonly trading_name: string | null;
}

/**
 * Which branch am I looking at?
 *
 * An owner reaches every branch (ADR-015), so without this the portal would
 * quietly show two shops' data as one — the same figure, twice the shop, no
 * indication. Whatever is on screen, this says where it came from.
 *
 * Managers and cashiers see the name and no menu: their branch is fixed by
 * their login and there is nothing to choose. It stays visible for them anyway,
 * because "which shop is this?" is worth answering even when the answer cannot
 * change — not least when the same person covers both.
 */
export function BranchSwitcher() {
  const { role, storeId, session } = useAuth();
  const userId = session?.user.id ?? null;
  const isOwner = role === "owner";
  /**
   * The stored branch is an owner's view filter and nothing else.
   *
   * It lives in localStorage keyed to the browser, not the person, so an owner
   * who picks a branch and hands the laptop to a manager would otherwise leave
   * their selection behind. A manager's branch is fixed by their JWT — the
   * server has always treated it that way, and this makes the screen agree.
   */
  const activeId = isOwner ? getActiveStoreId() : storeId;

  const stores = useQuery({
    queryKey: ["stores", "switcher"],
    queryFn: async () => {
      const { data, error } = await supabase.from("stores").select("id, trading_name").order("trading_name");
      if (error) throw error;
      return data as StoreRow[];
    },
  });

  /** Records whose choice this is before applying it, so it cannot be inherited. */
  function selectBranch(id: string | null): void {
    if (userId !== null) rememberActiveStoreOwner(userId);
    setActiveStoreId(id);
  }

  const all = stores.data ?? [];
  const active = activeId ? all.find((s) => s.id === activeId) : undefined;

  // "All branches" is a real, useful state for an owner — it is what makes
  // group takings possible — so it is named rather than shown as a blank.
  // A non-owner shows their own branch, looked up by id.
  //
  // This used to read `all[0]` — the first branch alphabetically — which was
  // right only for as long as a manager could see just one store. Widening
  // stores_select so a till could pick a transfer destination made every
  // manager see all four, and EBC GOWNS FLORIDA sorts first, so every manager
  // was labelled with someone else's shop while looking at their own data.
  const label = isOwner
    ? (active?.trading_name ?? (activeId ? "Unknown branch" : "All branches"))
    : (active?.trading_name ?? "—");

  if (!isOwner) {
    return (
      <span className="hidden shrink-0 items-center gap-xs text-sm text-muted-foreground md:flex">
        <Building2 size={14} className="shrink-0" />
        <span className="max-w-[16ch] truncate">{label}</span>
      </span>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex shrink-0 items-center gap-xs rounded-md px-sm py-xs text-sm font-medium text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
        <Building2 size={14} className="shrink-0 text-muted-foreground" />
        <span className="max-w-[14ch] truncate">{label}</span>
        <ChevronDown size={14} className="shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>Viewing</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => selectBranch(null)} className="gap-sm">
          {activeId === null ? <Check size={14} /> : <span className="w-[14px]" />}
          All branches
        </DropdownMenuItem>
        {all.map((store) => (
          <DropdownMenuItem key={store.id} onClick={() => selectBranch(store.id)} className="gap-sm">
            {activeId === store.id ? <Check size={14} /> : <span className="w-[14px]" />}
            {store.trading_name ?? "Unnamed branch"}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
