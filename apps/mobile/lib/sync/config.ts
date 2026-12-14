import type { SupabaseConfig } from "@sammys/sync";

/**
 * Where the backup lives. Set at build time (docs/SUPABASE_SETUP.md):
 *   EXPO_PUBLIC_SUPABASE_URL   https://<project>.supabase.co
 *   EXPO_PUBLIC_SUPABASE_KEY   the project's publishable key
 * Locally in apps/mobile/.env; for EAS builds as EAS environment variables. Both are
 * public by design (row-level security guards the data), but they stay out of git
 * so a fork never talks to Sammy's database by accident.
 *
 * Null when unset: the app works fully offline and the Backup screen says why
 * there is no backup.
 */
export function supabaseConfig(): SupabaseConfig | null {
  // Read as literal process.env.EXPO_PUBLIC_* so Expo inlines them into the bundle.
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.EXPO_PUBLIC_SUPABASE_KEY;
  if (!url || !key || !/^https:\/\//.test(url)) return null;
  return { url, key };
}
