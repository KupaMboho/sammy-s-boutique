import { describe, expect, it } from "vitest";
import { fromRemoteRow } from "./rows";

describe("fromRemoteRow", () => {
  it("drops the server-only columns", () => {
    const row = fromRemoteRow("customers", {
      id: "c1",
      owner_id: "u1",
      server_updated_at: "2026-12-14T08:00:00.123456+00:00",
      name: "Rudo",
    });
    expect(row).toEqual({ id: "c1", name: "Rudo" });
  });

  it("turns booleans back into 0/1", () => {
    const row = fromRemoteRow("products", { id: "p1", is_active: true, needs_review: false });
    expect(row).toMatchObject({ is_active: 1, needs_review: 0 });
  });

  it("writes timestamps the way the device does, so text comparison still sorts them", () => {
    const row = fromRemoteRow("sales", {
      id: "s1",
      created_at: "2026-12-14T08:00:00+00:00",
      updated_at: "2026-12-14T08:00:00.5+00:00",
      deleted_at: null,
      sold_at: "2026-12-14T10:00:00+02:00",
      closed_at: null,
      due_date: "2026-12-31",
    });
    expect(row).toMatchObject({
      created_at: "2026-12-14T08:00:00.000Z",
      updated_at: "2026-12-14T08:00:00.500Z",
      deleted_at: null,
      sold_at: "2026-12-14T08:00:00.000Z",
      closed_at: null,
      due_date: "2026-12-31",
    });
  });

  it("leaves columns of other tables alone", () => {
    const row = fromRemoteRow("customers", { id: "c1", is_active: true, sold_at: "x" });
    expect(row).toMatchObject({ is_active: true, sold_at: "x" });
  });
});

describe("toRemotePayload", () => {
  it("sends 0/1 flags as booleans and leaves everything else alone", async () => {
    const { toRemotePayload } = await import("./rows");
    expect(
      toRemotePayload("products", { id: "p1", is_active: 0, needs_review: 1, pack_size: 1 }),
    ).toEqual({
      id: "p1",
      is_active: false,
      needs_review: true,
      pack_size: 1,
    });
    expect(toRemotePayload("sales", { status: "completed", total_cents: 1 })).toEqual({
      status: "completed",
      total_cents: 1,
    });
  });
});
