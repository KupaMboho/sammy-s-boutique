import { OWNER_STAFF_ID, type Role, isRole } from "@sammys/core";

/** Who the signed-in person is in the business (ADR-018). */
export interface Membership {
  readonly userId: string;
  readonly businessId: string;
  readonly role: Role;
  /** Stamped on every row this person writes. The owner without a login-linked row is the fixed owner row. */
  readonly staffId: string | null;
  /** False until the staff_roles migration is on the server: writes then omit staff_id. */
  readonly serverHasRoles: boolean;
}

export type MembershipResult =
  | { readonly kind: "member"; readonly membership: Membership }
  | { readonly kind: "no_access" };

/** PostgREST's answer when a function is not on the server (the migration is not pushed yet). */
const FUNCTION_MISSING = new Set(["PGRST202", "42883"]);

/**
 * Turns the my_membership() answer into a Membership. Before the staff_roles
 * migration is on the server every signed-in person can only ever see their own
 * rows, so they are the owner of their own business: the same rule the server uses.
 */
export function readMembership(
  userId: string,
  data: unknown,
  error: { readonly code?: string } | null,
): MembershipResult {
  if (error) {
    if (error.code && FUNCTION_MISSING.has(error.code)) {
      return {
        kind: "member",
        membership: {
          userId,
          businessId: userId,
          role: "owner",
          staffId: null,
          serverHasRoles: false,
        },
      };
    }
    throw new Error("Could not check your access. Try again.");
  }
  const row = (data ?? {}) as Record<string, unknown>;
  const businessId = typeof row.business_id === "string" ? row.business_id : null;
  const role = row.role;
  if (!businessId || !isRole(role)) return { kind: "no_access" };
  const staffId = typeof row.staff_id === "string" ? row.staff_id : null;
  return {
    kind: "member",
    membership: {
      userId,
      businessId,
      role,
      staffId: staffId ?? (role === "owner" ? OWNER_STAFF_ID : null),
      serverHasRoles: true,
    },
  };
}
