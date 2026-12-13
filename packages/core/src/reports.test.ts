import { describe, expect, it } from "vitest";
import { DECEMBER, month, payments } from "../test/fixtures/month";
import {
  buildReport,
  expectedCash,
  formatPercentBp,
  outstandingBalances,
  slowMovers,
} from "./reports";

describe("buildReport: the hand-checked December fixture", () => {
  const r = buildReport(month, DECEMBER);

  it("counts S1, S2, S4 and S5 (the 1 Dec 00:30 sale); not the void, January or November", () => {
    expect(r.salesCount).toBe(4);
    // 12.00 + 11.00 + 9.00 + 4.00
    expect(r.salesTotalCents).toBe(3600);
    expect(r.averageSaleCents).toBe(900);
  });

  it("takes refunds off in the period they were given, including November's sale", () => {
    // R1 4.50 + R2 3.00
    expect(r.refundsCents).toBe(750);
    expect(r.revenueCents).toBe(2850);
  });

  it("cost of goods: line costs, less goods that went back into stock", () => {
    // S1 6.00 + 0.50, S2 3.00 + 3.00, S4 6.00, S5 1.00 = 19.50; R1 restocked 1 × 3.00
    // R2 was damaged, so its cost stays.
    expect(r.cogsCents).toBe(1650);
    expect(r.grossProfitCents).toBe(1200);
    // 12.00 / 28.50 = 42.105…% → 4211 bp
    expect(r.marginBp).toBe(4211);
  });

  it("net profit takes off expenses and stock written off", () => {
    // 2.50 + 1.00 (the 30 Nov expense is outside)
    expect(r.expensesCents).toBe(350);
    // damaged 3.00 − recount gain 1.00 + used (no cost) 0
    expect(r.stockLossCents).toBe(200);
    // 12.00 − 3.50 − 2.00
    expect(r.netProfitCents).toBe(650);
  });

  it("flags how much cost is estimated", () => {
    expect(r.estimatedCostUnits).toBe(2);
    expect(r.estimatedCogsCents).toBe(300);
    expect(r.unknownCostUnits).toBe(0);
  });

  it("profit by product, net of returns", () => {
    expect(r.products).toEqual([
      // L1 + L3 + L6 = 5 units, 24.00, cost 15.00; R1 −1 unit, −4.50, −3.00
      {
        productId: "P1",
        name: "Gel Polish",
        categoryName: "Gels",
        units: 4,
        revenueCents: 1950,
        cogsCents: 1200,
        profitCents: 750,
      },
      // L2 + L7 = 3 units, 6.00, cost 1.50
      {
        productId: "P2",
        name: "Nail File",
        categoryName: "Tools",
        units: 3,
        revenueCents: 600,
        cogsCents: 150,
        profitCents: 450,
      },
      // L4 2 units, 6.00, cost 3.00; R2 −1 unit, −3.00, cost stays (damaged)
      {
        productId: "P3",
        name: "Acetone",
        categoryName: "Liquids",
        units: 1,
        revenueCents: 300,
        cogsCents: 300,
        profitCents: 0,
      },
    ]);
    const sum = (k: "revenueCents" | "cogsCents") => r.products.reduce((s, p) => s + p[k], 0);
    expect(sum("revenueCents")).toBe(r.revenueCents);
    expect(sum("cogsCents")).toBe(r.cogsCents);
  });

  it("profit by category", () => {
    expect(r.categories).toEqual([
      { categoryName: "Gels", units: 4, revenueCents: 1950, profitCents: 750 },
      { categoryName: "Tools", units: 3, revenueCents: 600, profitCents: 450 },
      { categoryName: "Liquids", units: 1, revenueCents: 300, profitCents: 0 },
    ]);
  });

  it("best sellers by units and by profit", () => {
    expect(r.bestByUnits.map((p) => [p.name, p.units])).toEqual([
      ["Gel Polish", 4],
      ["Nail File", 3],
      ["Acetone", 1],
    ]);
    expect(r.bestByProfit.map((p) => [p.name, p.profitCents])).toEqual([
      ["Gel Polish", 750],
      ["Nail File", 450],
      ["Acetone", 0],
    ]);
  });

  it("payment mix nets refunds and voids per method, and adds up to revenue", () => {
    // cash 12.00 + 6.00 + 4.00 − 3.00; EcoCash 5.00 + 9.00 − 4.50; card +6.00 − 6.00 = 0 (hidden)
    expect(r.paymentMix).toEqual([
      { method: "cash", amountCents: 1900 },
      { method: "ecocash", amountCents: 950 },
    ]);
    expect(r.paymentMix.reduce((s, m) => s + m.amountCents, 0)).toBe(r.revenueCents);
  });

  it("daily trend by Harare date", () => {
    expect(r.daily).toHaveLength(31);
    const nonZero = r.daily.filter((d) => d.revenueCents !== 0 || d.profitCents !== 0);
    expect(nonZero).toEqual([
      // S1 12.00 (cost 6.50) + S5 4.00 (cost 1.00)
      { date: "2026-12-01", revenueCents: 1600, profitCents: 850 },
      // S2 11.00, cost 6.00
      { date: "2026-12-02", revenueCents: 1100, profitCents: 500 },
      // S4 at 23:30 Harare is still the 5th
      { date: "2026-12-05", revenueCents: 900, profitCents: 300 },
      // R1: −4.50 revenue, −3.00 cost
      { date: "2026-12-06", revenueCents: -450, profitCents: -150 },
      // R2: −3.00 revenue, cost stays
      { date: "2026-12-10", revenueCents: -300, profitCents: -300 },
    ]);
  });

  it("top customers net of their refunds", () => {
    // 11.00 + 9.00 − 4.50
    expect(r.topCustomers).toEqual([
      { customerId: "C1", name: "Rudo", salesCount: 2, revenueCents: 1550 },
    ]);
  });
});

describe("buildReport: edges", () => {
  it("an empty period is all zeros with no margin", () => {
    const r = buildReport(month, { from: "2027-03-01", to: "2027-03-01" });
    expect(r.salesCount).toBe(0);
    expect(r.revenueCents).toBe(0);
    expect(r.averageSaleCents).toBe(0);
    expect(r.marginBp).toBeNull();
    expect(r.daily).toEqual([{ date: "2027-03-01", revenueCents: 0, profitCents: 0 }]);
  });

  it("a voided sale contributes nothing, even its payments net to zero", () => {
    const r = buildReport(month, { from: "2026-12-02", to: "2026-12-02" });
    expect(r.salesCount).toBe(1);
    expect(r.paymentMix.find((m) => m.method === "card")).toBeUndefined();
  });

  it("open lay-bys are not revenue until completed", () => {
    const r = buildReport(
      {
        ...month,
        sales: [
          {
            id: "LB",
            soldAt: "2026-12-04T10:00:00.000Z",
            kind: "layby",
            status: "open",
            totalCents: 5000,
            customerId: null,
            customerName: null,
          },
        ],
      },
      DECEMBER,
    );
    expect(r.salesCount).toBe(0);
  });
});

describe("formatPercentBp", () => {
  it("formats basis points", () => {
    expect(formatPercentBp(4211)).toBe("42.11%");
    expect(formatPercentBp(5)).toBe("0.05%");
    expect(formatPercentBp(-1250)).toBe("-12.50%");
  });
});

describe("slowMovers", () => {
  const products = [
    {
      productId: "P1",
      name: "Gel Polish",
      onHand: 5,
      avgCostCents: 300,
      lastSoldAt: "2026-12-05T21:30:00.000Z",
    },
    {
      productId: "P4",
      name: "Nail Glue",
      onHand: 6,
      avgCostCents: 120,
      lastSoldAt: "2026-10-15T10:00:00.000Z",
    },
    { productId: "P5", name: "Rhinestones", onHand: 3, avgCostCents: null, lastSoldAt: null },
    { productId: "P6", name: "Brush", onHand: 0, avgCostCents: 100, lastSoldAt: null },
    { productId: "P7", name: "Tips", onHand: 2, avgCostCents: 100, lastSoldAt: null },
  ];

  it("lists stock not sold in 30 days, most money tied up first", () => {
    expect(slowMovers(products, "2026-12-31", 30)).toEqual([
      // 15 Oct → 31 Dec = 16 + 30 + 31 = 77 days; 6 × 1.20
      {
        productId: "P4",
        name: "Nail Glue",
        onHand: 6,
        valueCents: 720,
        costKnown: true,
        daysSinceSold: 77,
      },
      {
        productId: "P7",
        name: "Tips",
        onHand: 2,
        valueCents: 200,
        costKnown: true,
        daysSinceSold: null,
      },
      {
        productId: "P5",
        name: "Rhinestones",
        onHand: 3,
        valueCents: 0,
        costKnown: false,
        daysSinceSold: null,
      },
    ]);
  });

  it("90 days drops a product last sold 77 days ago", () => {
    expect(slowMovers(products, "2026-12-31", 90).map((p) => p.productId)).toEqual(["P7", "P5"]);
  });

  it("a sale exactly N days ago counts as slow", () => {
    const p = [{ ...products[0]!, lastSoldAt: "2026-12-01T10:00:00.000Z" }];
    expect(slowMovers(p, "2026-12-31", 30)).toHaveLength(1);
    expect(slowMovers(p, "2026-12-30", 30)).toHaveLength(0);
  });
});

describe("outstandingBalances", () => {
  it("adds what is still owed on credit sales and open lay-bys", () => {
    const sales = [
      { id: "CR", kind: "credit" as const, status: "completed" as const, totalCents: 1000 },
      { id: "LB", kind: "layby" as const, status: "open" as const, totalCents: 2000 },
      { id: "CRV", kind: "credit" as const, status: "voided" as const, totalCents: 800 },
      { id: "S", kind: "sale" as const, status: "completed" as const, totalCents: 500 },
      { id: "PAID", kind: "credit" as const, status: "completed" as const, totalCents: 300 },
    ];
    const pays = [
      { saleId: "CR", amountCents: 300 },
      { saleId: "LB", amountCents: 500 },
      { saleId: "PAID", amountCents: 300 },
    ];
    expect(outstandingBalances(sales, pays)).toEqual({ creditCents: 700, laybyCents: 1500 });
  });
});

describe("expectedCash", () => {
  it("cash taken on a Harare day, less cash refunds", () => {
    // S1 12.00 + S5 4.00 (00:30 on the 1st)
    expect(expectedCash(payments, "2026-12-01")).toBe(1600);
    expect(expectedCash(payments, "2026-12-02")).toBe(600);
    expect(expectedCash(payments, "2026-12-10")).toBe(-300);
    expect(expectedCash(payments, "2026-12-05")).toBe(0);
  });
});
