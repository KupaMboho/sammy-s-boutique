import { useQuery } from "@tanstack/react-query";
import { safeImageDataUri } from "@sammys/core";
import { supabase } from "./supabase";
import { useExplicitBranchId } from "./useActiveStore";

/**
 * The logo of the branch currently being worked in, for the portal's own chrome.
 *
 * The sidebar showed a bundled EBC GOWNS image to everyone, so a manager at THE
 * GOWN FACTORY was looking at another shop's brand all day — and the alt text
 * said "EBC HOLDINGS", which is a third name again. Four shops each have their
 * own mark on their own branch row; the portal should wear whichever one you
 * are actually in.
 *
 * Null means no single branch applies — an owner on "All branches" — and the
 * caller falls back to the group mark, which is the honest thing to show when
 * you are looking at all four at once.
 *
 * Whitelisted on the way out like every other place this column is rendered:
 * it is plain text any manager can write through PostgREST.
 */
export function useBranchLogo(): string | null {
  const storeId = useExplicitBranchId();

  const logo = useQuery({
    queryKey: ["stores", "chrome-logo", storeId],
    enabled: storeId !== null,
    // The branch mark changes about never; refetching it on every window focus
    // would re-download tens of kilobytes for nothing.
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("stores")
        .select("logo_data_uri")
        .eq("id", storeId ?? "")
        .single();
      if (error) throw error;
      return data.logo_data_uri as string | null;
    },
  });

  return safeImageDataUri(logo.data);
}
