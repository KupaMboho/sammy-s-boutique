import { describe, expect, it } from "vitest";
import { DECEMBER, month } from "../test/fixtures/month";
import {
  EXPENSE_COLUMNS,
  PURCHASE_COLUMNS,
  SALE_LINE_COLUMNS,
  STOCK_COLUMNS,
  toCsv,
} from "./exports";
import { costNote, reportHtml, reportText } from "./reportPdf";
import { buildReport } from "./reports";

describe("CSV exports", () => {
  it("writes money as plain decimals and keeps negatives numeric", () => {
    const csv = toCsv(EXPENSE_COLUMNS, [
      {
        spentOn: "2026-12-03",
        category: "Transport",
        amountCents: 250,
        method: null,
        note: "Kombi",
      },
    ]);
    expect(csv).toBe(
      "date,category,amount_usd,paid_with,note\r\n2026-12-03,Transport,2.50,,Kombi\r\n",
    );
  });

  it("neutralises formula text but not a negative amount", () => {
    const csv = toCsv(SALE_LINE_COLUMNS, [
      {
        receiptNo: "P-0001",
        soldAt: "2026-12-01 10:00",
        status: "Completed",
        product: '=HYPERLINK("x")',
        qty: 1,
        unitPriceCents: 200,
        multibuyDiscountCents: 0,
        lineDiscountCents: 0,
        lineTotalCents: 200,
        unitCostCents: 450,
        costSource: "average",
      },
    ]);
    const row = csv.split("\r\n")[1]!;
    expect(row).toContain(`"'=HYPERLINK(""x"")"`);
    // profit 2.00 − 4.50 stays a number a spreadsheet can add
    expect(row.endsWith(",-2.50")).toBe(true);
  });

  it("stock value is on hand × average cost, blank when unknown", () => {
    const base = {
      variant: null,
      category: "Gels",
      sellPriceCents: 500,
      reorderLevel: null,
      needsReview: false,
    };
    const csv = toCsv(STOCK_COLUMNS, [
      { ...base, product: "Gel", onHand: 4, avgCostCents: 97 },
      { ...base, product: "Tips", onHand: 3, avgCostCents: null },
      { ...base, product: "Glue", onHand: -1, avgCostCents: 120 },
    ]);
    const rows = csv.trim().split("\r\n");
    expect(rows[1]).toBe("Gel,,Gels,4,0.97,3.88,5.00,,no");
    expect(rows[2]).toBe("Tips,,Gels,3,,,5.00,,no");
    expect(rows[3]).toBe("Glue,,Gels,-1,1.20,0.00,5.00,,no");
  });

  it("purchases show the rate used", () => {
    const csv = toCsv(PURCHASE_COLUMNS, [
      {
        purchasedOn: "2026-12-04",
        supplier: "Nail Supplies SA",
        status: "received",
        zarPerUsdE4: 182_500,
        product: "Cuticle Oil",
        units: 24,
        unitCostZarCents: 1500,
        allocatedExtraZarCents: 6000,
        landedUnitCostUsdCents: 97,
      },
    ]);
    expect(csv.split("\r\n")[1]).toBe(
      "2026-12-04,Nail Supplies SA,received,18.25,Cuticle Oil,24,15.00,60.00,0.97",
    );
  });
});

describe("monthly report", () => {
  const r = buildReport(month, DECEMBER);
  const meta = {
    businessName: "Sammy's <Boutique>",
    title: "December 2026",
    generatedAt: "31 Dec 2026, 18:00",
    slowMovers: [
      {
        productId: "P4",
        name: "Nail Glue",
        onHand: 6,
        valueCents: 720,
        costKnown: true,
        daysSinceSold: 77,
      },
    ],
    slowMoverDays: 30,
    outstanding: { creditCents: 700, laybyCents: 0 },
  };

  it("the PDF page carries the fixture's numbers, escaped", () => {
    const html = reportHtml(r, meta);
    expect(html).toContain("Sammy&#39;s &lt;Boutique&gt;");
    expect(html).not.toContain("<Boutique>");
    expect(html).toContain("$28.50"); // revenue
    expect(html).toContain("$12.00"); // gross profit
    expect(html).toContain("42.11%");
    expect(html).toContain("$6.50"); // net profit
    expect(html).toContain("Nail Glue");
    expect(html).toContain("Still owed to you");
  });

  it("the text summary bolds the key lines and explains estimated cost", () => {
    const text = reportText(r, meta);
    expect(text).toContain("*Revenue: $28.50*");
    expect(text).toContain("*Net profit: $6.50*");
    expect(text).toContain("• Gel Polish: $7.50");
    expect(costNote(r)).toBe("2 items used the supplier list price as cost ($3.00).");
  });
});
