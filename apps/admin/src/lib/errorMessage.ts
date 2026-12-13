/**
 * Pulls a readable message out of anything a query might throw.
 *
 * Supabase rejects with a `PostgrestError` — a plain object carrying
 * `message`/`details`/`hint`/`code`, *not* an `Error` subclass. So the common
 * `err instanceof Error ? err.message : "Something went wrong"` shape is false
 * for exactly the errors that matter most here, and replaces a precise
 * server-side explanation with generic text.
 *
 * That is not academic: the sales report failed with PGRST201 ("more than one
 * relationship was found for 'transactions' and 'staff'"), and the screen
 * showed "Failed to load sales" — the one string guaranteed not to help anyone
 * work out why.
 */
export function errorMessage(error: unknown, fallback = "Something went wrong"): string {
  if (error instanceof Error && error.message) return error.message;

  if (typeof error === "object" && error !== null) {
    const shape = error as { message?: unknown; hint?: unknown; details?: unknown };
    const message = typeof shape.message === "string" ? shape.message.trim() : "";
    // PostgREST's `hint` is usually the actionable half ("Try changing 'staff'
    // to one of the following: ..."), so keep it when there is one.
    const hint = typeof shape.hint === "string" ? shape.hint.trim() : "";
    if (message && hint) return `${message} — ${hint}`;
    if (message) return message;

    const details = typeof shape.details === "string" ? shape.details.trim() : "";
    if (details) return details;
  }

  if (typeof error === "string" && error.trim()) return error.trim();

  return fallback;
}
