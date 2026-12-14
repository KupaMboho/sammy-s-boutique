import { describe, expect, it } from "vitest";
import { backupAge, backupLine, changeLabel } from "../lib/sync/status";

const NOW = Date.parse("2026-12-14T12:00:00.000Z");

describe("backupAge", () => {
  it("reads naturally", () => {
    expect(backupAge("2026-12-14T11:59:40.000Z", NOW)).toBe("just now");
    expect(backupAge("2026-12-14T11:59:00.000Z", NOW)).toBe("1 minute ago");
    expect(backupAge("2026-12-14T11:15:00.000Z", NOW)).toBe("45 minutes ago");
    expect(backupAge("2026-12-14T09:00:00.000Z", NOW)).toBe("3 hours ago");
    expect(backupAge("2026-12-12T12:00:00.000Z", NOW)).toBe("2 days ago");
  });
});

describe("backupLine", () => {
  const base = { phase: "idle" as const, pending: 0, failed: 0, lastBackupAt: null };

  it("puts stuck changes first", () => {
    expect(backupLine({ ...base, failed: 2, pending: 5 }, NOW)).toBe(
      "2 changes could not be backed up. Tap to see why.",
    );
  });

  it("says what is waiting, and why", () => {
    expect(backupLine({ ...base, phase: "offline", pending: 1 }, NOW)).toBe(
      "Offline. 1 change will back up when you are online.",
    );
    expect(backupLine({ ...base, pending: 3 }, NOW)).toBe("3 changes waiting to back up.");
    expect(backupLine({ ...base, phase: "signed_out", pending: 4 }, NOW)).toBe(
      "Not signed in. 4 changes saved on this phone only.",
    );
  });

  it("says when it last backed up", () => {
    expect(backupLine({ ...base, lastBackupAt: "2026-12-14T11:55:00.000Z" }, NOW)).toBe(
      "Backed up 5 minutes ago.",
    );
    expect(backupLine(base, NOW)).toBe("Not backed up yet.");
  });
});

describe("changeLabel", () => {
  it("names the change in Sammy's words", () => {
    expect(changeLabel("sales", "insert")).toBe("Sale");
    expect(changeLabel("products", "update")).toBe("Product (edit)");
    expect(changeLabel("mystery", "insert")).toBe("mystery");
  });
});
