/**
 * The owner's active branch.
 *
 * ADR-015 lets an owner reach every branch, which without a selection means
 * every list in the portal returns both merged — a stock figure spanning two
 * shops presented as one number is worse than not seeing the second shop at
 * all. Choosing a branch sends `x-active-store`, and RLS narrows to it.
 *
 * Held in localStorage rather than React state because it has to be readable at
 * the moment the Supabase client is constructed, before any component mounts.
 * That is also why switching branch reloads the page: the header is fixed on
 * the client at creation, and a reload is both the simplest way to change it
 * and the surest way to drop every cached query belonging to the old branch.
 * Showing Branch A's stock under Branch B's name for even a moment would be
 * worse than a flicker.
 *
 * This is a view filter, never a permission. The server ignores it for every
 * role but owner, whose access it can only narrow.
 */

const KEY = "sammys.activeStore";
const OWNER_KEY = "sammys.activeStore.user";

/**
 * Forget a branch selection that belongs to somebody else.
 *
 * The selection is stored per browser, not per person, so on a shared laptop an
 * owner's choice outlives their session and greets whoever signs in next. The
 * server has always ignored it for non-owners, which made the damage subtle
 * rather than absent: the screen named one branch while showing another's data.
 *
 * Called on every auth change with the current user's id. A different id — or
 * none, at sign-out — drops the selection.
 */
export function forgetActiveStoreIfNotMine(userId: string | null): void {
  try {
    const owner = window.localStorage.getItem(OWNER_KEY);
    if (userId !== null && owner === userId) return;
    window.localStorage.removeItem(KEY);
    window.localStorage.removeItem(OWNER_KEY);
  } catch {
    // Nothing stored means nothing to leak.
  }
}

/** Records who a selection belongs to, so the next person does not inherit it. */
export function rememberActiveStoreOwner(userId: string): void {
  try {
    window.localStorage.setItem(OWNER_KEY, userId);
  } catch {
    // A selection that cannot be attributed is one that will be dropped.
  }
}

export function getActiveStoreId(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    // Private browsing, or site data blocked. No selection simply means the
    // group view, which is a working state rather than a broken one.
    return null;
  }
}

export function setActiveStoreId(storeId: string | null): void {
  try {
    if (storeId === null) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, storeId);
  } catch {
    // If it cannot be stored it cannot be honoured, so don't reload into a
    // state that silently ignored the click.
    return;
  }
  window.location.reload();
}
