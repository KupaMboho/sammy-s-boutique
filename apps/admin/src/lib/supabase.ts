import { createClient } from "@supabase/supabase-js";
import type { Database } from "@sammys/db";
import { getActiveStoreId } from "./activeStore";

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!url || !anonKey) {
  throw new Error(
    "VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY must be set — see .env.example. " +
      "There is no fallback value: a silently-wrong Supabase URL is worse than a loud crash.",
  );
}

/**
 * `x-active-store` scopes an owner to one branch server-side, so no query in
 * the app needs a store filter of its own — RLS applies it to every table at
 * once. Set at construction because supabase-js fixes global headers then;
 * changing branch reloads the page (see lib/activeStore.ts).
 *
 * Omitted entirely when nothing is selected, which is the group view an owner
 * needs for reporting across both shops.
 */
const activeStore = getActiveStoreId();

export const supabase = createClient<Database>(url, anonKey, {
  global: { headers: activeStore ? { "x-active-store": activeStore } : {} },
});
