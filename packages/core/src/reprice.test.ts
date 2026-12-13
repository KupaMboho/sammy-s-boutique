import { describe, expect, it } from "vitest";
import { type RepricableLine, repriceLines, repriceSummary } from "./reprice";

const gown: RepricableLine & { discountCents: number } = {
  variantId: "v1",
  description: "Bachelor Gown — 42",
  unitPriceCents: 25000,
  depositCentsPerUnit: 25000,
  discountCents: 0,
};

const cap: RepricableLine & { discountCents: number } = {
  variantId: "v2",
  description: "Graduation Cap",
  unitPriceCents: 8000,
  discountCents: 0,
};

describe("repriceLines", () => {
  it("leaves everything alone when the institution prices nothing", () => {
    const result = repriceLines([gown, cap], () => null);
    expect(result.lines).toEqual([gown, cap]);
    expect(result.changes).toHaveLength(0);
  });

  it("applies an institution's lower rate and reports the change", () => {
    const result = repriceLines([gown, cap], (id) =>
      id === "v1" ? { unitPriceCents: 20000, depositCentsPerUnit: null } : null,
    );
    expect(result.lines[0]?.unitPriceCents).toBe(20000);
    expect(result.lines[1]).toEqual(cap);
    expect(result.changes).toHaveLength(1);
    expect(result.changedTotalCents).toBe(-5000);
  });

  it("leaves a line untouched when the quote matches what it already costs", () => {
    // No change is not a change. Reporting one would have the cashier hunting
    // for a difference that is not there.
    const result = repriceLines([gown], () => ({ unitPriceCents: 25000, depositCentsPerUnit: 25000 }));
    expect(result.changes).toHaveLength(0);
  });

  it("treats zero as a real price, not as 'no opinion'", () => {
    // A free cap on a bulk deal is a legitimate figure. `??` must not confuse it
    // with null the way `||` would.
    const result = repriceLines([cap], () => ({ unitPriceCents: 0, depositCentsPerUnit: null }));
    expect(result.lines[0]?.unitPriceCents).toBe(0);
    expect(result.changes).toHaveLength(1);
  });

  it("only overrides the fields the institution actually sets", () => {
    const result = repriceLines([gown], () => ({ unitPriceCents: 20000, depositCentsPerUnit: null }));
    expect(result.lines[0]?.unitPriceCents).toBe(20000);
    expect(result.lines[0]?.depositCentsPerUnit).toBe(25000);
  });

  it("can change a deposit without touching the price", () => {
    const result = repriceLines([gown], () => ({ unitPriceCents: null, depositCentsPerUnit: 10000 }));
    expect(result.lines[0]?.unitPriceCents).toBe(25000);
    expect(result.lines[0]?.depositCentsPerUnit).toBe(10000);
    // The price did not move, so there is nothing to warn the cashier about.
    expect(result.changes).toHaveLength(0);
  });

  it("quotes a hire line as a hire and a sale line as a sale", () => {
    // The failure this guards is not a rounding error: a hire priced at the
    // sale figure charges a graduate the full cost of a gown they hand back.
    const hireLine = { ...gown, kind: "hire" as const };
    const saleLine = { ...cap, kind: "sale" as const };
    const seen: string[] = [];
    repriceLines([hireLine, saleLine], (_id, kind) => {
      seen.push(kind);
      return null;
    });
    expect(seen).toEqual(["hire", "sale"]);
  });

  it("treats a line with no kind as a sale", () => {
    const seen: string[] = [];
    repriceLines([cap], (_id, kind) => {
      seen.push(kind);
      return null;
    });
    expect(seen).toEqual(["sale"]);
  });

  it("never rewrites an approved discount", () => {
    // A discount was authorised against a figure, with a reason recorded (OQ26).
    // Re-basing it on a new price would change an approved amount without a
    // second approval.
    const discounted = { ...gown, discountCents: 5000 };
    const result = repriceLines([discounted], () => ({ unitPriceCents: 20000, depositCentsPerUnit: null }));
    expect(result.lines[0]?.discountCents).toBe(5000);
  });

  it("preserves fields it does not know about", () => {
    const withExtra = { ...cap, kind: "sale" as const, taxRateBp: 0 };
    const result = repriceLines([withExtra], () => ({ unitPriceCents: 7000, depositCentsPerUnit: null }));
    expect(result.lines[0]?.kind).toBe("sale");
    expect(result.lines[0]?.taxRateBp).toBe(0);
  });
});

describe("repriceSummary", () => {
  it("says nothing when nothing changed", () => {
    expect(repriceSummary(repriceLines([gown], () => null), "Wits")).toBeNull();
  });

  it("names the institution, the direction and how much moved", () => {
    // The amount matters: "the total is lower" invites "by how much?" from the
    // customer standing there, and the old total is no longer on screen.
    const result = repriceLines([gown], () => ({ unitPriceCents: 20000, depositCentsPerUnit: null }));
    const summary = repriceSummary(result, "Wits");
    expect(summary).toContain("Wits");
    expect(summary).toContain("less");
    expect(summary).toContain("50");
  });

  it("says more when the institution's rate costs more", () => {
    // It can go up — a premium fabric on a negotiated list, say. Saying "less"
    // when a customer is being charged more would be worse than saying nothing.
    const result = repriceLines([gown], () => ({ unitPriceCents: 30000, depositCentsPerUnit: null }));
    expect(repriceSummary(result, "Wits")).toContain("more");
  });
});

describe("repriceLines — quantity breaks", () => {
  it("passes the line quantity through so a bulk break can apply", () => {
    // The pre-school sheet discounts from ten upwards. Without the quantity the
    // quote could only ever return the unit price, and a school ordering forty
    // gowns would silently pay the single-gown rate.
    const seen: number[] = [];
    repriceLines(
      [{ variantId: "v1", description: "Pre-school gown", unitPriceCents: 30000, qty: 40 }],
      (_variantId, _kind, quantity) => {
        seen.push(quantity);
        return null;
      },
    );
    expect(seen).toEqual([40]);
  });

  it("treats a line with no quantity as one", () => {
    const seen: number[] = [];
    repriceLines([{ variantId: "v1", description: "Gown", unitPriceCents: 30000 }], (_v, _k, quantity) => {
      seen.push(quantity);
      return null;
    });
    expect(seen).toEqual([1]);
  });

  it("applies the break price the quote returns", () => {
    const result = repriceLines(
      [{ variantId: "v1", description: "Pre-school gown", unitPriceCents: 30000, qty: 12 }],
      () => ({ unitPriceCents: 27000, depositCentsPerUnit: null }),
    );
    expect(result.lines[0]?.unitPriceCents).toBe(27000);
    expect(result.changedTotalCents).toBe(-3000);
  });
});

describe("fee lines", () => {
  it("leaves a fee line alone — an alteration charge is not price-listed", () => {
    // The figure on a fee line is one a manager typed and approved. Re-pricing
    // it would overwrite a deliberate amount with a catalogue one.
    const fee = { variantId: null, description: "Alterations", unitPriceCents: 5000, qty: 1 };
    const result = repriceLines([fee], () => ({ unitPriceCents: 1, depositCentsPerUnit: null }));
    expect(result.lines[0]?.unitPriceCents).toBe(5000);
    expect(result.changes).toEqual([]);
  });

  it("still reprices the product lines beside it", () => {
    const result = repriceLines(
      [
        { variantId: null, description: "Alterations", unitPriceCents: 5000, qty: 1 },
        { variantId: "v1", description: "Degree Hood", unitPriceCents: 48000, qty: 1 },
      ],
      (variantId) => (variantId === "v1" ? { unitPriceCents: 38000, depositCentsPerUnit: null } : null),
    );
    expect(result.lines[0]?.unitPriceCents).toBe(5000);
    expect(result.lines[1]?.unitPriceCents).toBe(38000);
    expect(result.changes).toHaveLength(1);
  });
});
