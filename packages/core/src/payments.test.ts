import { describe, expect, it } from "vitest";
import { mainPaymentMethod, quickCashOptions, settleTenders } from "./payments";

describe("settleTenders", () => {
  it("cash only with change", () => {
    const result = settleTenders(1350, [{ method: "cash", amountCents: 2000 }]);
    expect(result).toEqual({
      ok: true,
      changeCents: 650,
      payments: [
        {
          method: "cash",
          amountCents: 1350,
          tenderedCents: 2000,
          changeCents: 650,
          reference: null,
        },
      ],
    });
  });

  it("cash + EcoCash split: cash covers the rest, change from cash only", () => {
    // $13.50 due: EcoCash $10.00, cash $5.00 handed over → cash $3.50, change $1.50
    const result = settleTenders(1350, [
      { method: "ecocash", amountCents: 1000, reference: " MP123 " },
      { method: "cash", amountCents: 500 },
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.changeCents).toBe(150);
    expect(result.payments).toEqual([
      {
        method: "ecocash",
        amountCents: 1000,
        tenderedCents: null,
        changeCents: null,
        reference: "MP123",
      },
      { method: "cash", amountCents: 350, tenderedCents: 500, changeCents: 150, reference: null },
    ]);
    expect(result.payments.reduce((s, p) => s + p.amountCents, 0)).toBe(1350);
  });

  it("exact non-cash payment", () => {
    const result = settleTenders(900, [{ method: "card", amountCents: 900 }]);
    expect(result).toMatchObject({ ok: true, changeCents: 0 });
  });

  it("reports what is still owed", () => {
    expect(
      settleTenders(1350, [
        { method: "ecocash", amountCents: 1000 },
        { method: "cash", amountCents: 200 },
      ]),
    ).toEqual({ ok: false, reason: "underpaid", shortfallCents: 150 });
    expect(settleTenders(500, [])).toEqual({ ok: false, reason: "underpaid", shortfallCents: 500 });
  });

  it("refuses change on non-cash methods", () => {
    expect(settleTenders(1000, [{ method: "ecocash", amountCents: 1200 }])).toEqual({
      ok: false,
      reason: "non_cash_overpaid",
      excessCents: 200,
    });
  });

  it("refuses cash when other methods already covered the total", () => {
    expect(
      settleTenders(1000, [
        { method: "card", amountCents: 1000 },
        { method: "cash", amountCents: 500 },
      ]),
    ).toEqual({ ok: false, reason: "cash_not_needed", cashCents: 500 });
  });

  it("merges repeated methods and drops zero rows", () => {
    const result = settleTenders(1000, [
      { method: "cash", amountCents: 500 },
      { method: "card", amountCents: 0 },
      { method: "cash", amountCents: 700 },
    ]);
    expect(result).toMatchObject({
      ok: true,
      changeCents: 200,
      payments: [{ method: "cash", amountCents: 1000, tenderedCents: 1200 }],
    });
  });

  it("a fully discounted sale needs no payment", () => {
    expect(settleTenders(0, [])).toEqual({ ok: true, payments: [], changeCents: 0 });
  });

  it("rejects negative amounts", () => {
    expect(() => settleTenders(100, [{ method: "cash", amountCents: -1 }])).toThrow();
  });
});

describe("quickCashOptions", () => {
  it.each([
    [1350, [1350, 1500, 2000, 5000]],
    [500, [500, 1000, 2000, 5000]],
    [4200, [4200, 4500, 5000, 6000]],
    [10000, [10000]],
    [0, []],
  ])("%i → %j", (due, expected) => {
    expect(quickCashOptions(due)).toEqual(expected);
  });
});

describe("mainPaymentMethod", () => {
  it("picks the method that took the most", () => {
    expect(
      mainPaymentMethod([
        { method: "cash", amountCents: 350 },
        { method: "ecocash", amountCents: 1000 },
      ]),
    ).toBe("ecocash");
    expect(mainPaymentMethod([])).toBe("cash");
  });
});
