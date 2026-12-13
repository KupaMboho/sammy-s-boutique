import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv";
import { type EntityRecord, type ExistingRow, formatImportErrors, planImport } from "./importDiff";
import { blankTemplateCsv, exampleCsv, exportCsv } from "./importExport";
import { IMPORT_TEMPLATES, templateFor } from "./importTemplates";

const variants = templateFor("product_variants");
const institutions = templateFor("institutions");

function plan(template = institutions, csv: string, existing: readonly ExistingRow[] = []) {
  return planImport({ template, parsed: parseCsv(csv), existing });
}

describe("planImport — outcomes", () => {
  const header = "name,short_name,type,price_group_code,is_active,notes\n";

  it("plans a create for a row that matches nothing", () => {
    const result = plan(institutions, `${header}University of Cape Town,UCT,traditional_university,,TRUE,\n`);
    expect(result.summary.create).toBe(1);
    expect(result.rows[0]?.outcome).toBe("create");
    expect(result.rows[0]?.keyColumns).toEqual(["short_name"]);
    expect(result.applicable).toBe(true);
  });

  it("plans an update and names every field that moves", () => {
    const existing: ExistingRow[] = [
      {
        id: "inst-1",
        values: { name: "University of Cape Town", short_name: "UCT", type: "traditional_university", price_group_code: null, is_active: true, notes: null },
      },
    ];
    const result = plan(institutions, `${header}University of Cape Town,UCT,traditional_university,GRP-B,TRUE,\n`, existing);
    expect(result.summary.update).toBe(1);
    expect(result.rows[0]?.existingId).toBe("inst-1");
    expect(result.rows[0]?.changes).toEqual([
      { column: "price_group_code", from: null, to: "GRP-B" },
    ]);
  });

  it("plans no change when the row is identical — the round trip must be quiet", () => {
    const existing: ExistingRow[] = [
      {
        id: "inst-1",
        values: { name: "University of Cape Town", short_name: "UCT", type: "traditional_university", price_group_code: "GRP-B", is_active: true, notes: null },
      },
    ];
    const result = plan(institutions, `${header}University of Cape Town,UCT,traditional_university,GRP-B,TRUE,\n`, existing);
    expect(result.summary).toMatchObject({ noChange: 1, create: 0, update: 0, error: 0 });
  });

  it("matches an existing row case-insensitively, as the database's unique index does", () => {
    const existing: ExistingRow[] = [
      { id: "inst-1", values: { name: "University of Cape Town", short_name: "UCT", type: null, price_group_code: null, is_active: true, notes: null } },
    ];
    const result = plan(institutions, `${header}University of Cape Town,uct,,,TRUE,\n`, existing);
    expect(result.rows[0]?.outcome).not.toBe("create");
  });

  it("is idempotent — applying the same file twice plans nothing the second time", () => {
    const csv = `${header}University of Cape Town,UCT,traditional_university,,TRUE,\n`;
    const first = plan(institutions, csv);
    expect(first.summary.create).toBe(1);

    // What the caller would have written, fed back in as existing state.
    const written: ExistingRow[] = [{ id: "inst-1", values: first.rows[0]!.values }];
    const second = plan(institutions, csv, written);
    expect(second.summary).toMatchObject({ create: 0, update: 0, noChange: 1 });
  });
});

describe("planImport — errors", () => {
  const header = "name,short_name,type,price_group_code,is_active,notes\n";

  it("reports the offending column and the line the user sees", () => {
    const result = plan(institutions, `${header}Somewhere,SW,not_a_type,,TRUE,\n`);
    expect(result.rows[0]?.outcome).toBe("error");
    expect(result.rows[0]?.errors[0]?.column).toBe("type");
    expect(result.rows[0]?.lineNumber).toBe(2);
  });

  it("refuses to apply the whole file when one row is bad", () => {
    // Never partially applied: a half-loaded catalogue with no record of where
    // it stopped is worse than no import at all.
    const result = plan(
      institutions,
      `${header}Good One,G1,tvet,,TRUE,\nBad One,B1,not_a_type,,TRUE,\nGood Two,G2,tvet,,TRUE,\n`,
    );
    expect(result.summary.create).toBe(2);
    expect(result.summary.error).toBe(1);
    expect(result.applicable).toBe(false);
  });

  it("keeps checking the rest of the file after a bad row", () => {
    const result = plan(institutions, `${header}A,,bad,,TRUE,\nB,,worse,,TRUE,\n`);
    expect(result.summary.error).toBe(2);
  });

  it("errors on a row that cannot be identified rather than creating a duplicate", () => {
    const result = plan(institutions, "name,type\n,tvet\n");
    expect(result.rows[0]?.outcome).toBe("error");
  });

  it("rejects a file missing a required column", () => {
    const result = plan(institutions, "short_name,type\nUCT,tvet\n");
    expect(result.fileErrors.some((e) => e.includes("name"))).toBe(true);
    expect(result.applicable).toBe(false);
  });

  it("rejects a column the template does not know", () => {
    const result = plan(institutions, `name,short_name,made_up\nA,B,C\n`);
    expect(result.fileErrors.some((e) => e.includes("made_up"))).toBe(true);
  });

  it("writes a downloadable report naming line and column", () => {
    const result = plan(institutions, `${header}Somewhere,SW,not_a_type,,TRUE,\n`);
    expect(formatImportErrors(result)).toContain('Line 2, column "type"');
  });
});

describe("planImport — partial files and read-only columns", () => {
  it("leaves a column alone when the file does not carry it", () => {
    // Someone exporting two columns to fix a typo must not blank everything
    // else on the row.
    const existing: ExistingRow[] = [
      { id: "inst-1", values: { name: "Old Name", short_name: "UCT", type: "tvet", price_group_code: "GRP-B", is_active: true, notes: "keep me" } },
    ];
    const result = plan(institutions, "short_name,name\nUCT,New Name\n", existing);
    expect(result.rows[0]?.changes).toEqual([{ column: "name", from: "Old Name", to: "New Name" }]);
  });

  it("ignores a read-only column instead of failing the file", () => {
    // An export contains qty_available; re-importing it must not be an error,
    // and must not try to write it.
    const stock = templateFor("stock_counts");
    const result = plan(
      stock,
      "sku,branch_name,qty_counted,qty_available\nABC,EBC GOWNS FLORIDA,34,999\n",
    );
    expect(result.ignoredColumns).toContain("qty_available");
    expect(result.applicable).toBe(true);
    expect(result.rows[0]?.values).not.toHaveProperty("qty_available");
  });
});

describe("planImport — duplicate keys", () => {
  it("collapses a repeated key to one upsert, with the last row winning", () => {
    const header = "name,short_name,type,price_group_code,is_active,notes\n";
    const result = plan(
      institutions,
      `${header}Cape Town,UCT,tvet,,TRUE,\nCape Town,UCT,traditional_university,,TRUE,\n`,
    );
    expect(result.summary.create).toBe(1);
    expect(result.summary.superseded).toBe(1);
    // Marked, not dropped: silently discarding a row someone wrote is how a
    // price ends up not applied with nothing on screen to say so.
    expect(result.rows[0]?.outcome).toBe("superseded");
    expect(result.rows[1]?.values.type).toBe("traditional_university");
  });
});

describe("planImport — the money rule, end to end", () => {
  const header =
    "sku,category_name,product_name,sale_price,hire_price,deposit\n";

  it("an empty price is null and does not overwrite an existing figure with zero", () => {
    const existing: ExistingRow[] = [
      { id: "v1", values: { sku: "ABC", category_name: "Gowns", product_name: "Bachelor Gown", sale_price: 80000, hire_price: 25000, deposit: 25000 } },
    ];
    const result = plan(variants, `${header}ABC,Gowns,Bachelor Gown,,,\n`, existing);
    expect(result.rows[0]?.changes).toEqual([
      { column: "sale_price", from: 80000, to: null },
      { column: "hire_price", from: 25000, to: null },
      { column: "deposit", from: 25000, to: null },
    ]);
  });

  it("a 0 is a real change to zero, and is not confused with clearing the field", () => {
    const existing: ExistingRow[] = [
      { id: "v1", values: { sku: "ABC", category_name: "Gowns", product_name: "Bachelor Gown", sale_price: 80000, hire_price: null, deposit: null } },
    ];
    const result = plan(variants, `${header}ABC,Gowns,Bachelor Gown,0.00,,\n`, existing);
    expect(result.rows[0]?.changes).toEqual([{ column: "sale_price", from: 80000, to: 0 }]);
  });

  it("clearing a price that is already zero is a real change, not a no-op", () => {
    // null and 0 must never compare equal. If they did, "this is free" and
    // "this has no price set" would be indistinguishable in a diff.
    const existing: ExistingRow[] = [
      { id: "v1", values: { sku: "ABC", category_name: "Gowns", product_name: "Bachelor Gown", sale_price: 0, hire_price: null, deposit: null } },
    ];
    const result = plan(variants, `${header}ABC,Gowns,Bachelor Gown,,,\n`, existing);
    expect(result.rows[0]?.changes).toEqual([{ column: "sale_price", from: 0, to: null }]);
  });
});

describe("planImport — natural keys", () => {
  it("identifies a variant by sku when it has one", () => {
    const result = plan(variants, "sku,category_name,product_name\nABC,Gowns,Bachelor Gown\n");
    expect(result.rows[0]?.keyColumns).toEqual(["sku"]);
  });

  it("falls back to the attribute tuple when the sku is blank", () => {
    const csv =
      "sku,category_name,product_name,garment_type,size,type,fabric,colour,academic_level\n" +
      ",Gowns,Bachelor Gown,gown,L,Cambridge,Polyester,Black,Bachelor\n";
    const result = plan(variants, csv);
    expect(result.rows[0]?.keyColumns).toContain("fabric");
    expect(result.rows[0]?.outcome).toBe("create");
  });

  it("does not confuse a cashmere gown with the polyester one of the same size", () => {
    // The reason fabric is in the key at all: the same size gown is a different
    // price in a different material.
    const csv =
      "sku,category_name,product_name,garment_type,size,type,fabric,colour,academic_level\n" +
      ",Gowns,Bachelor Gown,gown,L,Cambridge,Polyester,Black,Bachelor\n" +
      ",Gowns,Bachelor Gown,gown,L,Cambridge,Cashmere,Black,Bachelor\n";
    const result = plan(variants, csv);
    expect(result.summary.create).toBe(2);
    expect(result.summary.superseded).toBe(0);
  });

  it("rejects a file with no way to identify a row at all", () => {
    const result = plan(variants, "category_name,product_name,size\nGowns,Bachelor Gown,L\n");
    expect(result.applicable).toBe(false);
    expect(result.fileErrors.join(" ")).toContain("identify");
  });
});

// ---------------------------------------------------------------------------
// §6: export → edit → re-import must round trip losslessly, for every template.
// ---------------------------------------------------------------------------

describe("round trip", () => {
  it.each(IMPORT_TEMPLATES.map((t) => [t.entity, t] as const))(
    "%s: the worked example re-imports as a clean create",
    (_entity, template) => {
      const result = planImport({ template, parsed: parseCsv(exampleCsv(template)), existing: [] });
      expect(result.fileErrors).toEqual([]);
      expect(result.summary.error).toBe(0);
      expect(result.summary.create).toBe(1);
    },
  );

  it.each(IMPORT_TEMPLATES.map((t) => [t.entity, t] as const))(
    "%s: exporting a row and re-importing it shows no change",
    (_entity, template) => {
      // The property that makes the dry run trustworthy. If an export of
      // untouched data reported changes, staff would stop reading the diff.
      const first = planImport({ template, parsed: parseCsv(exampleCsv(template)), existing: [] });
      const values = first.rows[0]!.values as EntityRecord;
      const existing: ExistingRow[] = [{ id: "row-1", values }];

      const exported = exportCsv(template, [values]);
      const second = planImport({ template, parsed: parseCsv(exported), existing });

      expect(second.summary.error).toBe(0);
      expect(second.rows[0]?.changes).toEqual([]);
      expect(second.summary.noChange).toBe(1);
    },
  );

  it.each(IMPORT_TEMPLATES.map((t) => [t.entity, t] as const))(
    "%s: the blank template has a header and no rows",
    (_entity, template) => {
      const parsed = parseCsv(blankTemplateCsv(template));
      expect(parsed.rows).toHaveLength(0);
      expect(parsed.headers).toEqual(template.columns.map((c) => c.name));
    },
  );

  it("round-trips a null price without turning it into zero", () => {
    const values: EntityRecord = { sku: "ABC", category_name: "Gowns", product_name: "Bachelor Gown", sale_price: null, hire_price: 0 };
    const exported = exportCsv(variants, [values]);
    const result = planImport({
      template: variants,
      parsed: parseCsv(exported),
      existing: [{ id: "v1", values }],
    });
    expect(result.rows[0]?.changes).toEqual([]);
  });
});

describe("templates", () => {
  it("every template's example fills every required column", () => {
    for (const template of IMPORT_TEMPLATES) {
      for (const column of template.columns) {
        if (column.required === true) {
          expect(template.example[column.name] ?? "").not.toBe("");
        }
      }
    }
  });

  it("every template's example has exactly the template's columns", () => {
    // The §6 anti-drift requirement: one definition, so a column cannot exist
    // in the header and be missing from the example.
    for (const template of IMPORT_TEMPLATES) {
      expect(Object.keys(template.example).sort()).toEqual(template.columns.map((c) => c.name).sort());
    }
  });

  it("every template can identify a row", () => {
    for (const template of IMPORT_TEMPLATES) {
      expect(template.naturalKeys.length).toBeGreaterThan(0);
      for (const candidate of template.naturalKeys) {
        for (const column of candidate) {
          expect(template.columns.some((c) => c.name === column)).toBe(true);
        }
      }
    }
  });
});
