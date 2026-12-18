import { describe, expect, it } from "vitest";
import { oneAtATime } from "../lib/db/port";
import { testDb } from "./sqlite";

/** Like SQLite: a second BEGIN while one is open fails. */
function fakeBegin() {
  let open = false;
  const order: string[] = [];
  const begin = async (work: () => Promise<void>) => {
    if (open) throw new Error("cannot start a transaction within a transaction");
    open = true;
    try {
      await work();
    } finally {
      open = false;
    }
  };
  return { begin, order };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 1));

describe("oneAtATime", () => {
  it("lets a sync write and a sale overlap without a nested BEGIN", async () => {
    const { begin, order } = fakeBegin();
    const transaction = oneAtATime(begin);
    await Promise.all([
      transaction(async () => {
        order.push("sync start");
        await tick();
        order.push("sync end");
      }),
      transaction(async () => {
        order.push("sale start");
        await tick();
        order.push("sale end");
      }),
    ]);
    expect(order).toEqual(["sync start", "sync end", "sale start", "sale end"]);
  });

  it("a failed transaction reports its error and does not block the next", async () => {
    const { begin } = fakeBegin();
    const transaction = oneAtATime(begin);
    const failed = transaction(async () => {
      throw new Error("boom");
    });
    const next = transaction(async () => {});
    await expect(failed).rejects.toThrow("boom");
    await expect(next).resolves.toBeUndefined();
  });

  it("the test database queues concurrent transactions too", async () => {
    const { db } = await testDb();
    await db.run("create table t (n integer)");
    await Promise.all(
      [1, 2, 3].map((n) =>
        db.transaction(async () => {
          await tick();
          await db.run("insert into t (n) values ($n)", { $n: n });
        }),
      ),
    );
    expect(await db.all<{ n: number }>("select n from t order by n")).toEqual([
      { n: 1 },
      { n: 2 },
      { n: 3 },
    ]);
  });
});
