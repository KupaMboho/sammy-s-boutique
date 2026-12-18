import { describe, expect, it } from "vitest";
import type { WriteContext } from "../lib/db/writeLocal";
import {
  markUploadFailed,
  markUploaded,
  pendingUploads,
  setProductImage,
  uploadsWaiting,
  usedImageNames,
} from "../lib/products/productImage";
import { testDb } from "./sqlite";

const DEVICE = "device-phone";
const PIC_A = "0193f2a4-1b2c-7d3e-8f40-123456789abc.jpg";
const PIC_B = "0193f2a4-1b2c-7d3e-8f40-123456789abd.jpg";
let seq = 0;
const ctx = (now = "2026-12-19T09:00:00.000Z"): WriteContext => ({
  deviceId: DEVICE,
  now,
  newId: () => `id-${++seq}`,
});
const sharedCols = `'2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', null, '${DEVICE}'`;

async function fixture() {
  const { raw, db } = await testDb();
  raw.exec(`
    insert into categories (id, created_at, updated_at, deleted_at, device_id, key, name, sort_order)
      values ('cat', ${sharedCols}, 'tools', 'Tools', 1);
    insert into products (id, created_at, updated_at, deleted_at, device_id, category_id, name, pack_size, needs_review)
      values ('drill', ${sharedCols}, 'cat', 'Rotary drill', 1, 0),
             ('gone', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', '2026-12-02T00:00:00.000Z', '${DEVICE}', 'cat', 'Old', 1, 0);
  `);
  return { raw, db };
}

describe("product pictures", () => {
  it("sets a picture, queues it once and bumps updated_at for sync", async () => {
    const { raw, db } = await fixture();
    await setProductImage(db, ctx(), "drill", PIC_A);
    await setProductImage(db, ctx("2026-12-19T09:01:00.000Z"), "drill", PIC_A);
    expect(
      raw.prepare("select image_id, updated_at from products where id = 'drill'").get(),
    ).toEqual({
      image_id: PIC_A,
      updated_at: "2026-12-19T09:01:00.000Z",
    });
    expect(await pendingUploads(db)).toEqual([{ imageName: PIC_A, attempts: 0 }]);
    expect(await uploadsWaiting(db)).toBe(1);
  });

  it("clears a picture without queueing anything", async () => {
    const { raw, db } = await fixture();
    await setProductImage(db, ctx(), "drill", null);
    expect(raw.prepare("select image_id from products where id = 'drill'").get()).toEqual({
      image_id: null,
    });
    expect(await uploadsWaiting(db)).toBe(0);
  });

  it("refuses a name that is not a picture name", async () => {
    const { db } = await fixture();
    await expect(setProductImage(db, ctx(), "drill", "../evil.jpg")).rejects.toThrow(/picture/);
  });

  it("tracks failed and finished uploads", async () => {
    const { db } = await fixture();
    await setProductImage(db, ctx(), "drill", PIC_A);
    await markUploadFailed(db, PIC_A, "offline");
    expect(await pendingUploads(db)).toEqual([{ imageName: PIC_A, attempts: 1 }]);
    await markUploaded(db, PIC_A);
    expect(await uploadsWaiting(db)).toBe(0);
  });

  it("lists the pictures live products use", async () => {
    const { raw, db } = await fixture();
    await setProductImage(db, ctx(), "drill", PIC_A);
    raw.exec(`update products set image_id = '${PIC_B}' where id = 'gone'`);
    expect(await usedImageNames(db)).toEqual([PIC_A]);
  });
});
