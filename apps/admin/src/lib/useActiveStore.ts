import { getActiveStoreId } from "./activeStore";
import { useAuth } from "./auth";

/**
 * The branch a write belongs to: the one being viewed, not the one on the login.
 *
 * An owner's JWT names the branch their account was created against, which for
 * a business with four shops is simply whichever came first. Every list in the
 * portal is scoped to the *active* branch by RLS, so a page that read from the
 * switcher and wrote from the JWT was reading one shop and writing to another.
 *
 * That failed loudly in some places and quietly in others. Receiving stock while
 * viewing another branch was refused outright — `can_access_store` narrows an
 * owner to their active branch, so the insert named a shop the session could not
 * write to and Postgres rejected the row. Adding a cashier that way did not fail
 * at all: it succeeded, against the wrong shop.
 *
 * Falling back to the login's branch keeps the single-branch case working and
 * the group view harmless for reads. Anywhere a write must not guess — staff,
 * tablets — the caller checks for an explicit selection instead of relying on
 * this fallback.
 */
export function useActiveStoreId(): string | null {
  const { storeId, role } = useAuth();
  // Only an owner has a choice of branch. For everyone else the stored value is
  // someone else's selection left in the browser, and honouring it would aim
  // their writes at a shop they cannot write to — the server would refuse the
  // row, which is a confusing way to learn you were on the wrong screen.
  if (role !== "owner") return storeId;
  return getActiveStoreId() ?? storeId;
}

/**
 * The branch, but only when one has actually been chosen.
 *
 * `useActiveStoreId` falls back to the login's branch so a write always has a
 * home. That is wrong for a screen showing something only one branch can
 * answer — VAT registration, a hire policy — because an owner on "All branches"
 * would be shown their own shop's figures under a heading that says otherwise.
 * Two screens have already gone wrong that way.
 *
 * Null means "no single branch applies here". A non-owner always has one.
 */
export function useExplicitBranchId(): string | null {
  const { storeId, role } = useAuth();
  if (role !== "owner") return storeId;
  return getActiveStoreId();
}
