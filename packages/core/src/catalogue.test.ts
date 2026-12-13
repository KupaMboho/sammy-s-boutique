import { describe, expect, it } from "vitest";
import { type RawCatalogueRow, validateCatalogueImport, validateCatalogueRow } from "./catalogue";

function row(overrides: Partial<RawCatalogueRow> = {}): RawCatalogueRow {
  return {
    category: "Degree Gowns",
    product: "Bachelor Gown",
    sku: "",
    size: "L",
    academicLevel: "Bachelor",
    type: "",
    colour: "",
    fabric: "",
    isSellable: "true",
    isHireable: "true",
    salePrice: "1200.00",
    hirePrice: "250.00",
    deposit: "250.00",
    replacementValue: "1200.00",
    reorderPoint: "3",
    ...overrides,
  };
}

describe("validateCatalogueRow", () => {
  it("accepts a fully specified row", () => {
    const result = validateCatalogueRow(row(), 1);
    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") return;
    expect(result.row.salePriceCents).toBe(120_000);
    expect(result.row.hirePriceCents).toBe(25_000);
    expect(result.row.depositCents).toBe(25_000);
    expect(result.row.reorderPoint).toBe(3);
  });

  it("blanks become null, not empty strings", () => {
    const result = validateCatalogueRow(row({ sku: "  " }), 1);
    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") return;
    expect(result.row.sku).toBeNull();
  });

  it("rejects a missing category or product", () => {
    expect(validateCatalogueRow(row({ category: "" }), 1).kind).toBe("invalid");
    expect(validateCatalogueRow(row({ product: "  " }), 1).kind).toBe("invalid");
  });

  it("rejects a variant that is neither sellable nor hireable", () => {
    const result = validateCatalogueRow(row({ isSellable: "false", isHireable: "false" }), 1);
    expect(result.kind).toBe("invalid");
    if (result.kind !== "invalid") return;
    expect(result.errors.some((e) => e.includes("sellable, hireable, or both"))).toBe(true);
  });

  it("imports a sellable row with no sale price yet, flagged as needing pricing", () => {
    const result = validateCatalogueRow(row({ isSellable: "true", isHireable: "false", salePrice: "", deposit: "" }), 1);
    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") return;
    expect(result.row.salePriceCents).toBeNull();
    expect(result.row.needsPricing).toBe(true);
  });

  it("imports a hireable row with no hire price or deposit yet, flagged as needing pricing", () => {
    const result = validateCatalogueRow(
      row({ isSellable: "false", salePrice: "", isHireable: "true", hirePrice: "", deposit: "" }),
      1,
    );
    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") return;
    expect(result.row.hirePriceCents).toBeNull();
    expect(result.row.depositCents).toBeNull();
    expect(result.row.needsPricing).toBe(true);
  });

  it("does not flag needsPricing when every required price is set", () => {
    const result = validateCatalogueRow(row(), 1);
    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") return;
    expect(result.row.needsPricing).toBe(false);
  });

  it("does not require hire fields for a sale-only row", () => {
    const result = validateCatalogueRow(
      row({ isSellable: "true", isHireable: "false", hirePrice: "", deposit: "" }),
      1,
    );
    expect(result.kind).toBe("ok");
  });

  it("rejects a malformed money amount", () => {
    const result = validateCatalogueRow(row({ salePrice: "not-a-price" }), 1);
    expect(result.kind).toBe("invalid");
    if (result.kind !== "invalid") return;
    expect(result.errors.some((e) => e.includes("salePrice"))).toBe(true);
  });

  it("rejects a negative-looking amount", () => {
    const result = validateCatalogueRow(row({ salePrice: "-50" }), 1);
    expect(result.kind).toBe("invalid");
  });

  it("rejects sub-cent precision", () => {
    const result = validateCatalogueRow(row({ salePrice: "10.999" }), 1);
    expect(result.kind).toBe("invalid");
  });

  it("accepts yes/no and 1/0 as boolean spellings", () => {
    expect(validateCatalogueRow(row({ isSellable: "yes", isHireable: "no", deposit: "" }), 1).kind).toBe("ok");
    expect(validateCatalogueRow(row({ isSellable: "1", isHireable: "0", deposit: "" }), 1).kind).toBe("ok");
  });

  it("rejects an unparseable boolean", () => {
    const result = validateCatalogueRow(row({ isSellable: "maybe" }), 1);
    expect(result.kind).toBe("invalid");
  });

  it("defaults reorderPoint to 0 when blank", () => {
    const result = validateCatalogueRow(row({ reorderPoint: "" }), 1);
    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") return;
    expect(result.row.reorderPoint).toBe(0);
  });

  it("rejects a fractional reorderPoint", () => {
    const result = validateCatalogueRow(row({ reorderPoint: "3.5" }), 1);
    expect(result.kind).toBe("invalid");
  });

  it("carries the 1-indexed row number through to the error", () => {
    const result = validateCatalogueRow(row({ category: "" }), 7);
    expect(result.kind).toBe("invalid");
    if (result.kind !== "invalid") return;
    expect(result.rowNumber).toBe(7);
  });
});

describe("validateCatalogueImport", () => {
  it("summarises a mixed batch", () => {
    const summary = validateCatalogueImport([
      row({ category: "Degree Gowns", product: "Bachelor Gown", size: "S" }),
      row({ category: "Degree Gowns", product: "Bachelor Gown", size: "M" }),
      row({ category: "Diploma Gowns", product: "Diploma Gown" }),
      row({ category: "" }), // invalid
    ]);

    expect(summary.validRows).toHaveLength(3);
    expect(summary.invalidRows).toHaveLength(1);
    expect(summary.categoryCount).toBe(2);
    expect(summary.productCount).toBe(2); // two Bachelor Gown sizes count as one product
    expect(summary.needsPricingCount).toBe(0);
  });

  it("counts rows that import but still need pricing", () => {
    const summary = validateCatalogueImport([
      row({ category: "Degree Gowns", product: "Bachelor Gown", size: "S" }),
      row({ category: "Degree Gowns", product: "Bachelor Gown", size: "M", salePrice: "", deposit: "" }),
    ]);
    expect(summary.validRows).toHaveLength(2);
    expect(summary.needsPricingCount).toBe(1);
  });

  it("returns empty summaries for an empty import", () => {
    const summary = validateCatalogueImport([]);
    expect(summary.validRows).toHaveLength(0);
    expect(summary.invalidRows).toHaveLength(0);
    expect(summary.categoryCount).toBe(0);
  });
});
