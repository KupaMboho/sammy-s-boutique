import { describe, expect, it } from "vitest";
import {
  createMutation,
  markFailed,
  markSynced,
  markSyncing,
  pendingCount,
  selectDueMutations,
} from "./outbox";
import { MAX_AUTOMATIC_ATTEMPTS } from "./backoff";
import type { QueuedMutation } from "./types";

const NOW = "2026-03-10T10:00:00.000Z";

function baseMutation() {
  return createMutation({
    id: "mut-1",
    table: "sales",
    op: "insert",
    rowId: "txn-1",
    payload: { total_cents: 25_000 },
    now: NOW,
  });
}

describe("createMutation", () => {
  it("starts with zero attempts and no error", () => {
    const mutation = baseMutation();
    expect(mutation.attempts).toBe(0);
    expect(mutation.lastError).toBeNull();
    expect(mutation.nextRetryAt).toBeNull();
  });
});

describe("markSyncing / markSynced", () => {
  it("transitions a mutation through the happy path", () => {
    const syncing = markSyncing(baseMutation());
    expect(syncing.status).toBe("syncing");

    const synced = markSynced(syncing);
    expect(synced.status).toBe("synced");
    expect(synced.lastError).toBeNull();
  });
});

describe("markFailed", () => {
  it("increments attempts and schedules a retry", () => {
    const { mutation, exhausted } = markFailed(baseMutation(), "network error", NOW, () => 0.5);
    expect(mutation.attempts).toBe(1);
    expect(mutation.status).toBe("pending");
    expect(mutation.lastError).toBe("network error");
    expect(mutation.nextRetryAt).not.toBeNull();
    expect(exhausted).toBe(false);
  });

  it("schedules the retry strictly after 'now'", () => {
    const { mutation } = markFailed(baseMutation(), "err", NOW, () => 0.5);
    expect(Date.parse(mutation.nextRetryAt!)).toBeGreaterThan(Date.parse(NOW));
  });

  it("marks the mutation failed (not pending) once the retry budget is exhausted", () => {
    let mutation: QueuedMutation = { ...baseMutation(), status: "pending" };
    let exhausted = false;
    for (let i = 0; i < MAX_AUTOMATIC_ATTEMPTS; i++) {
      const result = markFailed(mutation, "still failing", NOW, () => 0.5);
      mutation = result.mutation;
      exhausted = result.exhausted;
    }
    expect(exhausted).toBe(true);
    expect(mutation.status).toBe("failed");
    expect(mutation.nextRetryAt).toBeNull();
  });
});

describe("selectDueMutations", () => {
  function queued(overrides: Partial<QueuedMutation> = {}): QueuedMutation {
    return { ...baseMutation(), status: "pending", ...overrides };
  }

  it("selects a pending mutation with no scheduled retry", () => {
    const due = selectDueMutations([queued()], NOW);
    expect(due).toHaveLength(1);
  });

  it("excludes a mutation whose retry time is still in the future", () => {
    const future = new Date(Date.parse(NOW) + 60_000).toISOString();
    const due = selectDueMutations([queued({ nextRetryAt: future })], NOW);
    expect(due).toHaveLength(0);
  });

  it("includes a mutation whose retry time has passed", () => {
    const past = new Date(Date.parse(NOW) - 60_000).toISOString();
    const due = selectDueMutations([queued({ nextRetryAt: past })], NOW);
    expect(due).toHaveLength(1);
  });

  it("excludes synced, syncing and failed mutations", () => {
    const due = selectDueMutations(
      [queued({ status: "synced" }), queued({ status: "syncing" }), queued({ status: "failed" })],
      NOW,
    );
    expect(due).toHaveLength(0);
  });

  it("holds a row's later changes while an earlier one waits out its backoff", () => {
    const future = new Date(Date.parse(NOW) + 60_000).toISOString();
    const due = selectDueMutations(
      [
        queued({ id: "insert", rowId: "p1", nextRetryAt: future }),
        queued({ id: "update", rowId: "p1", op: "update" }),
        queued({ id: "other-row", rowId: "p2" }),
      ],
      NOW,
    );
    expect(due.map((m) => m.id)).toEqual(["other-row"]);
  });

  it("holds a row's later changes behind a failed one, until a person retries it", () => {
    const due = selectDueMutations(
      [
        queued({ id: "stuck", rowId: "p1", status: "failed" }),
        queued({ id: "later", rowId: "p1", op: "update" }),
      ],
      NOW,
    );
    expect(due).toHaveLength(0);
  });

  it("lets the same row's changes go together, in order, when both are due", () => {
    const due = selectDueMutations(
      [queued({ id: "a", rowId: "p1" }), queued({ id: "b", rowId: "p1", op: "update" })],
      NOW,
    );
    expect(due.map((m) => m.id)).toEqual(["a", "b"]);
  });

  it("does not hold back the same row id in a different table", () => {
    const future = new Date(Date.parse(NOW) + 60_000).toISOString();
    const due = selectDueMutations(
      [
        queued({ id: "a", table: "sales", rowId: "x", nextRetryAt: future }),
        queued({ id: "b", table: "products", rowId: "x" }),
      ],
      NOW,
    );
    expect(due.map((m) => m.id)).toEqual(["b"]);
  });
});

describe("pendingCount", () => {
  it("counts pending and syncing, not synced or failed", () => {
    const mutations: QueuedMutation[] = [
      { ...baseMutation(), status: "pending" },
      { ...baseMutation(), status: "syncing" },
      { ...baseMutation(), status: "synced" },
      { ...baseMutation(), status: "failed" },
    ];
    expect(pendingCount(mutations)).toBe(2);
  });

  it("is zero for an empty outbox", () => {
    expect(pendingCount([])).toBe(0);
  });
});
