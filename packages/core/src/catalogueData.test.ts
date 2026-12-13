/**
 * The catalogue files in /data/catalogue are transcribed from EBC's supplier
 * price sheets by hand, and are imported through the admin portal. A typo in
 * one of them — a misspelled enum, a price written "R1 300", a SKU repeated —
 * would surface as a failed import in front of whoever is doing the loading.
 *
 * Checking them here means a bad row fails the build instead, which is the
 * cheaper place to find it. The files are data, not fixtures: nothing in the
 * app reads them at runtime.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv";
import { formatImportErrors, planImport } from "./importDiff";
import { templateFor } from "./importTemplates";

const DIR = fileURLToPath(new URL("../../../data/catalogue/", import.meta.url));

const FILES = [
  ["01-products.csv", "products", 30],
  ["02-product-variants.csv", "product_variants", 50],
  ["03-price-list-items.csv", "price_list_items", 32],
  ["04-price-list-item-tiers.csv", "price_list_item_tiers", 4],
] as const;

describe("the catalogue data files", () => {
  it.each(FILES)("%s imports with no errors", (file, entity) => {
    const plan = planImport({
      template: templateFor(entity),
      parsed: parseCsv(readFileSync(DIR + file, "utf8")),
      existing: [],
    });
    expect(formatImportErrors(plan)).toBe("");
    expect(plan.applicable).toBe(true);
  });

  it.each(FILES)("%s has no duplicate or superseded rows", (file, entity, expected) => {
    // A repeated natural key would silently collapse two sheet rows into one
    // price, and the loader would see a row count that looked right.
    const plan = planImport({
      template: templateFor(entity),
      parsed: parseCsv(readFileSync(DIR + file, "utf8")),
      existing: [],
    });
    expect(plan.summary.superseded).toBe(0);
    expect(plan.summary.create).toBe(expected);
  });

  it("every price list item points at a SKU the variants file defines", () => {
    // The import order depends on this: variants load first, and a price for a
    // SKU that does not exist would fail halfway through the price list.
    const variants = planImport({
      template: templateFor("product_variants"),
      parsed: parseCsv(readFileSync(`${DIR}02-product-variants.csv`, "utf8")),
      existing: [],
    });
    const skus = new Set(variants.rows.map((row) => row.values.sku));

    for (const [file, entity] of [
      ["03-price-list-items.csv", "price_list_items"],
      ["04-price-list-item-tiers.csv", "price_list_item_tiers"],
    ] as const) {
      const plan = planImport({
        template: templateFor(entity),
        parsed: parseCsv(readFileSync(DIR + file, "utf8")),
        existing: [],
      });
      for (const row of plan.rows) {
        expect(skus, `${file} line ${row.lineNumber}`).toContain(row.values.sku);
      }
    }
  });

  it("every variant names a product the products file defines", () => {
    const products = planImport({
      template: templateFor("products"),
      parsed: parseCsv(readFileSync(`${DIR}01-products.csv`, "utf8")),
      existing: [],
    });
    const known = new Set(
      products.rows.map((row) => `${String(row.values.category_name)}|${String(row.values.product_name)}`),
    );

    const variants = planImport({
      template: templateFor("product_variants"),
      parsed: parseCsv(readFileSync(`${DIR}02-product-variants.csv`, "utf8")),
      existing: [],
    });
    for (const row of variants.rows) {
      expect(known, `line ${row.lineNumber}`).toContain(
        `${String(row.values.category_name)}|${String(row.values.product_name)}`,
      );
    }
  });

  it("no sale price is zero — a free garment would be a transcription slip, not a decision", () => {
    // 0 is a legitimate price in this system, which is exactly why an unintended
    // one is dangerous: nothing downstream would question it.
    const variants = planImport({
      template: templateFor("product_variants"),
      parsed: parseCsv(readFileSync(`${DIR}02-product-variants.csv`, "utf8")),
      existing: [],
    });
    for (const row of variants.rows) {
      expect(row.values.sale_price, `line ${row.lineNumber}`).not.toBe(0);
      expect(row.values.hire_price, `line ${row.lineNumber}`).not.toBe(0);
    }
  });
});
