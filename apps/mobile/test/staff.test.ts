import { describe, expect, it } from "vitest";
import type { WriteContext } from "../lib/db/writeLocal";
import { OWNER_STAFF_ID, ensureOwnerStaff, listStaff } from "../lib/staff/staff";
import { seedId } from "../lib/db/seedId";
import { testDb } from "./sqlite";

const ctx = (staffId: string | null = null): WriteContext => ({
  deviceId: "phone",
  now: "2026-12-15T08:00:00.000Z",
  newId: () => "id-1",
  staffId,
});

describe("staff", () => {
  it("uses the fixed owner id the website also uses", () => {
    expect(OWNER_STAFF_ID).toBe(seedId("staff", "owner"));
  });

  it("gives every device the same owner row, once, and queues it for sync", async () => {
    const { db } = await testDb();
    await ensureOwnerStaff(db, ctx());
    await ensureOwnerStaff(db, ctx());
    expect(await listStaff(db)).toEqual([
      { id: OWNER_STAFF_ID, name: "Owner", role: "owner", email: null },
    ]);
    const queued = await db.all<{ table: string }>(`select "table" from _outbox`);
    expect(queued).toEqual([{ table: "staff" }]);
  });

  it("lists active staff by role, and skips anyone removed or with an unknown role", async () => {
    const { raw, db } = await testDb();
    await ensureOwnerStaff(db, ctx());
    const shared = `'x', 'x', null, 'web'`;
    raw.exec(`
      insert into staff (id, created_at, updated_at, deleted_at, device_id, name, role, is_active)
      values ('s1', ${shared}, 'Tendai', 'supervisor', 1),
             ('m1', ${shared}, 'Rudo', 'manager', 1),
             ('gone', ${shared}, 'Old', 'manager', 0);
    `);
    expect((await listStaff(db)).map((s) => s.name)).toEqual(["Owner", "Rudo", "Tendai"]);
  });

  it("stamps who wrote a row", async () => {
    const { db } = await testDb();
    await ensureOwnerStaff(db, ctx("m1"));
    const row = await db.first<{ staff_id: string }>("select staff_id from staff");
    expect(row?.staff_id).toBe(OWNER_STAFF_ID);
  });
});
