import { describe, expect, it, vi } from "vitest";
import { runSyncCycle } from "./engine";
import type { LocalStore, PushOutcome, RemoteClient } from "./engine";
import { createMutation } from "./outbox";
import type { PullResult, QueuedMutation } from "./types";
import type { WatermarkStore } from "./watermark";

const NOW = "2026-03-10T10:00:00.000Z";

/** In-memory fakes — the whole point of injecting adapters (BRIEF §5.1: testable without a device). */
class FakeLocalStore implements LocalStore {
  mutations = new Map<string, QueuedMutation>();
  watermarks: WatermarkStore = {};
  applied: { table: string; rows: readonly Record<string, unknown>[] }[] = [];

  async getQueuedMutations() {
    return [...this.mutations.values()];
  }
  async saveMutation(mutation: QueuedMutation) {
    this.mutations.set(mutation.id, mutation);
  }
  async getWatermarks() {
    return this.watermarks;
  }
  async saveWatermark(table: string, value: string) {
    this.watermarks = { ...this.watermarks, [table]: value };
  }
  async applyPulledRows(table: string, rows: readonly Record<string, unknown>[]) {
    this.applied.push({ table, rows });
  }
}

class FakeRemoteClient implements RemoteClient {
  online = true;
  pushResults = new Map<string, PushOutcome>();
  pullResults = new Map<string, PullResult>();
  pushedMutationIds: string[] = [];
  batchSizes: number[] = [];

  async isOnline() {
    return this.online;
  }
  async push(mutations: readonly QueuedMutation[]): Promise<readonly PushOutcome[]> {
    this.batchSizes.push(mutations.length);
    return mutations.map((mutation) => {
      this.pushedMutationIds.push(mutation.id);
      return this.pushResults.get(mutation.id) ?? { ok: true };
    });
  }
  async pull(table: string, _watermark?: string | null): Promise<PullResult> {
    return this.pullResults.get(table) ?? { table, rows: [], nextWatermark: null };
  }
  changedTables?: (
    watermarks: WatermarkStore,
    tables: readonly string[],
  ) => Promise<readonly string[]>;
}

function queuedMutation(id: string, overrides: Partial<QueuedMutation> = {}): QueuedMutation {
  return {
    ...createMutation({
      id,
      table: "sales",
      op: "insert",
      rowId: `row-${id}`,
      payload: {},
      now: NOW,
    }),
    status: "pending",
    ...overrides,
  };
}

describe("runSyncCycle — offline", () => {
  it("reports offline and does not attempt to push or pull", async () => {
    const local = new FakeLocalStore();
    const remote = new FakeRemoteClient();
    remote.online = false;
    local.mutations.set("m1", queuedMutation("m1"));

    const status = await runSyncCycle(remote, local, { now: () => NOW });

    expect(status.phase).toBe("offline");
    expect(status.pendingCount).toBe(1);
    expect(remote.pushedMutationIds).toHaveLength(0);
  });
});

describe("runSyncCycle — push", () => {
  it("pushes a due mutation and marks it synced", async () => {
    const local = new FakeLocalStore();
    const remote = new FakeRemoteClient();
    local.mutations.set("m1", queuedMutation("m1"));

    const status = await runSyncCycle(remote, local, { now: () => NOW, pullTables: [] });

    expect(remote.pushedMutationIds).toEqual(["m1"]);
    expect(local.mutations.get("m1")?.status).toBe("synced");
    expect(status.phase).toBe("idle");
    expect(status.pendingCount).toBe(0);
  });

  it("leaves a failed mutation pending with a scheduled retry, and reports the error", async () => {
    const local = new FakeLocalStore();
    const remote = new FakeRemoteClient();
    local.mutations.set("m1", queuedMutation("m1"));
    remote.pushResults.set("m1", { ok: false, error: "connection reset" });

    const status = await runSyncCycle(remote, local, {
      now: () => NOW,
      pullTables: [],
      random: () => 0.5,
    });

    const stored = local.mutations.get("m1");
    expect(stored?.status).toBe("pending");
    expect(stored?.attempts).toBe(1);
    expect(stored?.nextRetryAt).not.toBeNull();
    expect(status.pendingCount).toBe(1);
    expect(status.lastError).toBe("connection reset");
  });

  it("reports failedCount once a mutation exhausts its retry budget", async () => {
    const local = new FakeLocalStore();
    const remote = new FakeRemoteClient();
    local.mutations.set("m1", queuedMutation("m1", { attempts: 9 }));
    remote.pushResults.set("m1", { ok: false, error: "400 malformed payload" });

    const status = await runSyncCycle(remote, local, {
      now: () => NOW,
      pullTables: [],
      random: () => 0.5,
    });

    expect(local.mutations.get("m1")?.status).toBe("failed");
    expect(status.failedCount).toBe(1);
    expect(status.pendingCount).toBe(0); // failed mutations don't count as still-pending
  });

  it("does not push a mutation whose retry backoff has not elapsed", async () => {
    const local = new FakeLocalStore();
    const remote = new FakeRemoteClient();
    const future = new Date(Date.parse(NOW) + 60_000).toISOString();
    local.mutations.set("m1", queuedMutation("m1", { nextRetryAt: future }));

    await runSyncCycle(remote, local, { now: () => NOW, pullTables: [] });

    expect(remote.pushedMutationIds).toHaveLength(0);
  });

  it("pushes multiple due mutations in order", async () => {
    const local = new FakeLocalStore();
    const remote = new FakeRemoteClient();
    local.mutations.set("m1", queuedMutation("m1"));
    local.mutations.set("m2", queuedMutation("m2"));

    await runSyncCycle(remote, local, { now: () => NOW, pullTables: [] });

    expect(remote.pushedMutationIds).toEqual(["m1", "m2"]);
  });

  it("does not re-push an already-synced mutation", async () => {
    const local = new FakeLocalStore();
    const remote = new FakeRemoteClient();
    local.mutations.set("m1", queuedMutation("m1", { status: "synced" }));

    await runSyncCycle(remote, local, { now: () => NOW, pullTables: [] });

    expect(remote.pushedMutationIds).toHaveLength(0);
  });

  it("reclaims a mutation stranded in `syncing` by a crash or reload mid-push", async () => {
    // Without reclaiming, this is a permanent zombie: selectDueMutations only
    // ever picks `pending`, so it is never retried, while pendingCount still
    // counts it — a pending total that never drains and never shows as failed.
    const local = new FakeLocalStore();
    const remote = new FakeRemoteClient();
    local.mutations.set("m1", queuedMutation("m1", { status: "syncing" }));

    const status = await runSyncCycle(remote, local, { now: () => NOW, pullTables: [] });

    expect(remote.pushedMutationIds).toEqual(["m1"]);
    expect(local.mutations.get("m1")?.status).toBe("synced");
    expect(status.pendingCount).toBe(0);
  });
});

describe("runSyncCycle — pull", () => {
  it("applies pulled rows and advances the watermark", async () => {
    const local = new FakeLocalStore();
    const remote = new FakeRemoteClient();
    remote.pullResults.set("stock_movements", {
      table: "stock_movements",
      rows: [{ id: "sm-1" }],
      nextWatermark: "2026-03-10T09:00:00Z|sm-1",
    });

    await runSyncCycle(remote, local, { now: () => NOW, pullTables: ["stock_movements"] });

    expect(local.applied).toHaveLength(1);
    expect(local.applied[0]?.table).toBe("stock_movements");
    expect(local.watermarks.stock_movements).toBe("2026-03-10T09:00:00Z|sm-1");
  });

  it("does not touch the watermark when a table has nothing new", async () => {
    const local = new FakeLocalStore();
    local.watermarks = { stock_movements: "2026-03-10T09:00:00Z" };
    const remote = new FakeRemoteClient();

    await runSyncCycle(remote, local, { now: () => NOW, pullTables: ["stock_movements"] });

    expect(local.applied).toHaveLength(0);
    expect(local.watermarks.stock_movements).toBe("2026-03-10T09:00:00Z");
  });

  it("passes each table's own watermark to pull, independently", async () => {
    const local = new FakeLocalStore();
    local.watermarks = { sales: "2026-03-01T00:00:00Z" };
    const remote = new FakeRemoteClient();
    const pullSpy = vi.spyOn(remote, "pull");

    await runSyncCycle(remote, local, { now: () => NOW, pullTables: ["sales", "payments"] });

    expect(pullSpy).toHaveBeenCalledWith("sales", "2026-03-01T00:00:00Z");
    expect(pullSpy).toHaveBeenCalledWith("payments", null);
  });

  it("continues pulling remaining tables after one table's pull throws", async () => {
    const local = new FakeLocalStore();
    const remote = new FakeRemoteClient();
    vi.spyOn(remote, "pull").mockImplementation(async (table) => {
      if (table === "sales") throw new Error("boom");
      return {
        table,
        rows: [{ id: "p-1" }],
        nextWatermark: "2026-03-10T09:30:00Z|p-1",
      };
    });

    const status = await runSyncCycle(remote, local, {
      now: () => NOW,
      pullTables: ["sales", "payments"],
    });

    expect(local.applied.some((a) => a.table === "payments")).toBe(true);
    expect(status.lastError).toBe("boom");
  });
});

describe("runSyncCycle — end to end", () => {
  it("a full cycle reports idle with zero pending after a clean push+pull", async () => {
    const local = new FakeLocalStore();
    const remote = new FakeRemoteClient();
    local.mutations.set("m1", queuedMutation("m1"));

    const status = await runSyncCycle(remote, local, { now: () => NOW, pullTables: [] });

    expect(status).toEqual({
      phase: "idle",
      pendingCount: 0,
      failedCount: 0,
      lastSyncedAt: NOW,
      lastError: null,
    });
  });
});

describe("a connection that dies mid-cycle", () => {
  /** Fails every pull, and counts how many it was asked for. */
  class FailingRemote extends FakeRemoteClient {
    attempted: string[] = [];
    override async pull(table: string): Promise<PullResult> {
      this.attempted.push(table);
      throw new Error("Network request timed out");
    }
  }

  it("stops after three consecutive failures instead of grinding through every table", async () => {
    // Every request now carries a 30-second deadline, so a dead connection
    // costs 30s per table. Across thirty tables that is a quarter of an hour
    // with the cycle guard held — the tablet reads "Syncing" and never does.
    const local = new FakeLocalStore();
    const remote = new FailingRemote();

    const result = await runSyncCycle(remote, local, {
      pullTables: ["a", "b", "c", "d", "e", "f", "g", "h"],
    });

    expect(remote.attempted).toEqual(["a", "b", "c"]);
    expect(result.phase).toBe("idle");
    expect(result.lastError).toContain("Connection lost");
  });

  it("keeps going when failures are not consecutive", async () => {
    // One bad table is not a bad connection, and must not stop the rest.
    const local = new FakeLocalStore();
    const remote = new FailingRemote();
    let call = 0;
    remote.pull = async (table: string): Promise<PullResult> => {
      remote.attempted.push(table);
      call += 1;
      if (call % 2 === 1) throw new Error("transient");
      return { table, rows: [], nextWatermark: null };
    };

    await runSyncCycle(remote, local, { pullTables: ["a", "b", "c", "d", "e", "f"] });
    expect(remote.attempted).toEqual(["a", "b", "c", "d", "e", "f"]);
  });

  it("always settles, so the cycle guard is released", async () => {
    // The reason this matters: SyncProvider holds runningRef until the promise
    // settles. A cycle that never returns stops syncing for good.
    const local = new FakeLocalStore();
    const remote = new FailingRemote();
    await expect(
      runSyncCycle(remote, local, { pullTables: ["a", "b", "c", "d"] }),
    ).resolves.toBeDefined();
  });
});

describe("pushing in batches", () => {
  it("sends due mutations in batches of the configured size, in order", async () => {
    const local = new FakeLocalStore();
    const remote = new FakeRemoteClient();
    for (const id of ["m1", "m2", "m3", "m4", "m5"]) local.mutations.set(id, queuedMutation(id));

    await runSyncCycle(remote, local, { now: () => NOW, pullTables: [], pushBatchSize: 2 });

    expect(remote.batchSizes).toEqual([2, 2, 1]);
    expect(remote.pushedMutationIds).toEqual(["m1", "m2", "m3", "m4", "m5"]);
  });

  it("marks only the mutations the server refused", async () => {
    const local = new FakeLocalStore();
    const remote = new FakeRemoteClient();
    local.mutations.set("m1", queuedMutation("m1"));
    local.mutations.set("m2", queuedMutation("m2"));
    remote.pushResults.set("m2", { ok: false, error: "violates check constraint" });

    await runSyncCycle(remote, local, { now: () => NOW, pullTables: [], random: () => 0.5 });

    expect(local.mutations.get("m1")?.status).toBe("synced");
    expect(local.mutations.get("m2")?.status).toBe("pending");
    expect(local.mutations.get("m2")?.lastError).toBe("violates check constraint");
  });

  it("stops pushing and skips the pull when a push gets no answer", async () => {
    const local = new FakeLocalStore();
    const remote = new FakeRemoteClient();
    for (const id of ["m1", "m2", "m3"]) local.mutations.set(id, queuedMutation(id));
    let calls = 0;
    remote.push = async () => {
      calls += 1;
      throw new Error("Network request failed");
    };
    const pullSpy = vi.spyOn(remote, "pull");

    const status = await runSyncCycle(remote, local, {
      now: () => NOW,
      pushBatchSize: 1,
      random: () => 0.5,
    });

    expect(calls).toBe(1);
    expect(pullSpy).not.toHaveBeenCalled();
    expect(local.mutations.get("m1")?.attempts).toBe(1);
    expect(local.mutations.get("m2")?.attempts).toBe(0);
    expect(status.lastSyncedAt).toBeNull();
    expect(status.lastError).toBe("Network request failed");
  });

  it("does not push an update while the same row's insert is waiting to retry", async () => {
    const local = new FakeLocalStore();
    const remote = new FakeRemoteClient();
    const future = new Date(Date.parse(NOW) + 60_000).toISOString();
    local.mutations.set("ins", queuedMutation("ins", { rowId: "p1", nextRetryAt: future }));
    local.mutations.set("upd", queuedMutation("upd", { rowId: "p1", op: "update" }));

    await runSyncCycle(remote, local, { now: () => NOW, pullTables: [] });

    expect(remote.pushedMutationIds).toEqual([]);
  });
});

describe("pulling page by page", () => {
  it("keeps pulling while pages are full, saving the watermark after each page", async () => {
    const local = new FakeLocalStore();
    const remote = new FakeRemoteClient();
    const pages: PullResult[] = [
      { table: "sales", rows: [{ id: "a" }, { id: "b" }], nextWatermark: "t1|b", hasMore: true },
      { table: "sales", rows: [{ id: "c" }], nextWatermark: "t2|c", hasMore: false },
    ];
    const seen: (string | null)[] = [];
    remote.pull = async (_table: string, watermark?: string | null) => {
      seen.push(watermark ?? null);
      return pages.shift()!;
    };

    const status = await runSyncCycle(remote, local, { now: () => NOW, pullTables: ["sales"] });

    expect(seen).toEqual([null, "t1|b"]);
    expect(local.applied.map((a) => a.rows.length)).toEqual([2, 1]);
    expect(local.watermarks.sales).toBe("t2|c");
    expect(status.lastSyncedAt).toBe(NOW);
  });

  it("stops at the page limit and does not call the backup complete", async () => {
    const local = new FakeLocalStore();
    const remote = new FakeRemoteClient();
    let n = 0;
    remote.pull = async (table) => {
      n += 1;
      return { table, rows: [{ id: `r${n}` }], nextWatermark: `t${n}|r${n}`, hasMore: true };
    };

    const status = await runSyncCycle(remote, local, {
      now: () => NOW,
      pullTables: ["sales"],
      maxPagesPerTable: 3,
    });

    expect(n).toBe(3);
    expect(local.watermarks.sales).toBe("t3|r3");
    expect(status.lastSyncedAt).toBeNull();
  });

  it("only pulls the tables the server says have changed", async () => {
    const local = new FakeLocalStore();
    local.watermarks = { sales: "t0|x" };
    const remote = new FakeRemoteClient();
    const asked: unknown[] = [];
    remote.changedTables = async (watermarks: WatermarkStore, tables: readonly string[]) => {
      asked.push(watermarks, tables);
      return ["payments"];
    };
    const pullSpy = vi.spyOn(remote, "pull");

    await runSyncCycle(remote, local, { now: () => NOW, pullTables: ["sales", "payments"] });

    expect(asked).toEqual([{ sales: "t0|x" }, ["sales", "payments"]]);
    expect(pullSpy.mock.calls.map((c) => c[0])).toEqual(["payments"]);
  });

  it("falls back to every table when the change check fails", async () => {
    const local = new FakeLocalStore();
    const remote = new FakeRemoteClient();
    remote.changedTables = async () => {
      throw new Error("rpc missing");
    };
    const pullSpy = vi.spyOn(remote, "pull");

    await runSyncCycle(remote, local, { now: () => NOW, pullTables: ["sales", "payments"] });

    expect(pullSpy.mock.calls.map((c) => c[0])).toEqual(["sales", "payments"]);
  });
});
