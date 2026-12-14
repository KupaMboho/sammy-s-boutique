import { type Role, isRole } from "@sammys/core";
import { seedId } from "../db/seedId";
import type { Db } from "../db/port";
import { type WriteContext, insertRow, shared } from "../db/writeLocal";

/**
 * The business's people (ADR-018). The owner's row has the same fixed id on every
 * device, so the phone and the tablet merge it like the seeded catalogue. The
 * owner manages everyone else from the admin website; the rows reach the devices
 * by sync.
 */
export const OWNER_STAFF_ID = seedId("staff", "owner");

export interface StaffMember {
  readonly id: string;
  readonly name: string;
  readonly role: Role;
  readonly email: string | null;
}

interface StaffRow {
  id: string;
  name: string;
  role: string;
  email: string | null;
}

/** Active staff, owner first, then by name. */
export async function listStaff(db: Db): Promise<StaffMember[]> {
  const rows = await db.all<StaffRow>(
    `select id, name, role, email from staff
     where is_active = 1 and deleted_at is null
     order by case role when 'owner' then 0 when 'manager' then 1 else 2 end, name`,
  );
  return rows.flatMap((r) => (isRole(r.role) ? [{ ...r, role: r.role }] : []));
}

/** Makes sure this device knows the owner (every install, including ones from before v5). */
export async function ensureOwnerStaff(db: Db, ctx: WriteContext): Promise<void> {
  const existing = await db.first<{ id: string }>("select id from staff where id = $id", {
    $id: OWNER_STAFF_ID,
  });
  if (existing) return;
  await db.transaction(() =>
    insertRow(db, ctx, "staff", {
      id: OWNER_STAFF_ID,
      ...shared(ctx),
      staff_id: OWNER_STAFF_ID,
      name: "Owner",
      role: "owner",
      email: null,
      user_id: null,
      is_active: 1,
    }),
  );
}
