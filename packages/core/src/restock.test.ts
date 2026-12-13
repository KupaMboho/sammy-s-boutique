import { describe, expect, it } from "vitest";
import { buildRestockList, restockText } from "./restock";
import {
  expenseFormSchema,
  fieldErrors,
  purchaseHeaderSchema,
  purchaseLineSchema,
  supplierFormSchema,
} from "./schemas";

const candidates = [
  { name: "BG Primer", variant: null, onHand: 0, level: 3, packSize: 24, listCostZarCents: 1_500 },
  { name: "Glass Cup", variant: null, onHand: 5, level: 3, packSize: 1, listCostZarCents: null },
  {
    name: "Cuticle Oil",
    variant: "30ml",
    onHand: 3,
    level: 3,
    packSize: 12,
    listCostZarCents: 1_500,
  },
  { name: "Drill", variant: null, onHand: -1, level: 1, packSize: 1, listCostZarCents: null },
];

describe("restock list", () => {
  it("lists everything at or below its level, most urgent first, with packs", () => {
    const list = buildRestockList(candidates);
    expect(list.items.map((i) => [i.name, i.packs, i.units, i.estimateZarCents])).toEqual([
      ["BG Primer", 1, 24, 36_000], // 3 below its level
      ["Drill", 3, 3, null], // 2 below: from −1 to 2 needs 3
      ["Cuticle Oil", 1, 12, 18_000], // at its level
    ]);
    expect(list.estimateZarCents).toBe(54_000);
    expect(list.unknownCostCount).toBe(1);
  });

  it("writes a WhatsApp order message", () => {
    expect(restockText(buildRestockList(candidates), "Sammy's Boutique", "13 Dec 2026")).toBe(
      [
        "*Sammy's Boutique: order list* (13 Dec 2026)",
        "",
        "• BG Primer: 1 pack of 24",
        "• Drill: 3",
        "• Cuticle Oil (30ml): 1 pack of 12",
        "",
        `Estimated: ${new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR" }).format(540)}`,
        "(1 without a price)",
      ].join("\n"),
    );
  });

  it("is empty when nothing is low", () => {
    const list = buildRestockList([{ ...candidates[1]! }]);
    expect(list.items).toEqual([]);
    expect(restockText(list, "S", "d")).toBe("*S: order list* (d)\n");
  });
});

describe("Phase 2 forms", () => {
  it("purchase header: date, rate, extras", () => {
    expect(
      purchaseHeaderSchema.parse({
        purchasedOn: "2026-12-11",
        rate: "18.25",
        extraCostsZar: "60",
        note: "",
      }),
    ).toEqual({ purchasedOn: "2026-12-11", rate: 182_500, extraCostsZar: 6_000, note: null });
    const bad = purchaseHeaderSchema.safeParse({
      purchasedOn: "11/12/2026",
      rate: "0",
      extraCostsZar: "x",
      note: "",
    });
    expect(bad.success).toBe(false);
    if (!bad.success) {
      expect(Object.keys(fieldErrors(bad.error)).sort()).toEqual([
        "extraCostsZar",
        "purchasedOn",
        "rate",
      ]);
    }
  });

  it("purchase line: packs and loose units, at least one unit", () => {
    expect(
      purchaseLineSchema.parse({ packs: "2", packSize: "12", looseUnits: "", unitCostZar: "15" }),
    ).toEqual({ packs: 2, packSize: 12, looseUnits: 0, unitCostZar: 1_500 });
    expect(
      purchaseLineSchema.safeParse({ packs: "", packSize: "12", looseUnits: "", unitCostZar: "15" })
        .success,
    ).toBe(false);
    expect(
      purchaseLineSchema.safeParse({ packs: "1", packSize: "12", looseUnits: "", unitCostZar: "" })
        .success,
    ).toBe(false);
  });

  it("expense and supplier", () => {
    expect(
      expenseFormSchema.parse({
        spentOn: "2026-12-13",
        category: "transport",
        amountUsd: "2.50",
        method: "Cash",
        note: " Kombi ",
      }),
    ).toEqual({
      spentOn: "2026-12-13",
      category: "transport",
      amountUsd: 250,
      method: "Cash",
      note: "Kombi",
    });
    expect(
      expenseFormSchema.safeParse({
        spentOn: "2026-12-13",
        category: "transport",
        amountUsd: "0",
        method: "",
        note: "",
      }).success,
    ).toBe(false);
    expect(
      supplierFormSchema.parse({
        name: " BG ",
        country: "",
        contactName: "",
        phone: "",
        notes: "",
      }),
    ).toMatchObject({ name: "BG", country: null });
    expect(
      supplierFormSchema.safeParse({ name: "", country: "", contactName: "", phone: "", notes: "" })
        .success,
    ).toBe(false);
  });
});
