/**
 * The import/export templates — one per catalogue entity.
 *
 * This module is the single source for what a template contains: the admin
 * generates the blank template, the filled example, the export header and the
 * import parser from the same definitions, so a column cannot exist in one and
 * not the others. That is the §6 requirement that they "can't drift", and the
 * only way to get it is to stop writing the header down twice.
 *
 * Column names match database columns 1:1 except where a CSV has to refer to
 * another row by something a human can type — an institution's short name
 * rather than its uuid. Those are named `*_short_name` / `*_name` and resolved
 * on import; the brief asks for exactly that, and a uuid column in a
 * spreadsheet is a column nobody can fill in by hand.
 */

import {
  type CellResult,
  type CellValue,
  parseBooleanCell,
  parseDateCell,
  parseEnumCell,
  parseIntegerCell,
  parseMoneyCell,
  parseTextCell,
} from "./csv";

export type ColumnType = "text" | "money" | "integer" | "boolean" | "enum" | "date";

export interface ColumnDef {
  readonly name: string;
  readonly type: ColumnType;
  /** Must be present and non-empty on every row. */
  readonly required?: boolean;
  readonly enumValues?: readonly string[];
  /**
   * Exported for reference, refused on import. `qty_available` is derived, so
   * accepting it would let a spreadsheet contradict the ledger.
   */
  readonly readOnly?: boolean;
  /** Shown in the template's help text and in the admin column header tooltip. */
  readonly note?: string;
}

export interface ImportTemplate {
  readonly entity: string;
  readonly title: string;
  /** Shown above the table in the import screen — what this file is for. */
  readonly description: string;
  readonly columns: readonly ColumnDef[];
  /**
   * Candidate natural keys, most specific first. The first key whose columns
   * are all present and non-empty on a row identifies that row. §6.5 needs two:
   * a sku when there is one, the attribute tuple when there is not.
   */
  readonly naturalKeys: readonly (readonly string[])[];
  /** One filled row, used for the "download an example" button. */
  readonly example: Readonly<Record<string, string>>;
}

// Enum values mirror the Postgres enums. Kept as consts so a typo fails the
// build rather than becoming a row error nobody can explain.
export const INSTITUTION_TYPES = [
  "traditional_university",
  "university_of_technology",
  "comprehensive_university",
  "private_college",
  "tvet",
  "school",
  "preschool",
  "church",
  "other",
] as const;

export type InstitutionType = (typeof INSTITUTION_TYPES)[number];

/** Narrows a form value or a CSV cell to the enum, or null if it is neither. */
export function asInstitutionType(value: string | null | undefined): InstitutionType | null {
  if (value === null || value === undefined || value === "") return null;
  return INSTITUTION_TYPES.find((type) => type === value) ?? null;
}

export const GARMENT_TYPES = [
  "gown",
  "cap",
  "hood",
  "sash",
  "belt",
  "bib",
  "tassel",
  "bonnet",
  "tam",
  "stole",
  "set",
] as const;

export const HOOD_STYLES = ["plain", "one_cord", "two_cords", "v_shape", "petersham"] as const;
export const GARMENT_TRIMS = ["none", "silver", "gold", "pipping", "lined"] as const;
export const TAX_CLASSES = ["standard", "zero_rated", "exempt"] as const;
export const PRICE_SCOPE_TYPES = ["global", "institution_group", "institution"] as const;

/** The money/null rule, stated on every template so it is impossible to miss. */
export const MONEY_RULE =
  "Prices are rands with two decimals, e.g. 800.00. An empty cell means the price is not set here and falls through to the next level. A 0 means a real price of zero. They are not the same thing.";

const institutions: ImportTemplate = {
  entity: "institutions",
  title: "Institutions",
  description:
    "Universities, colleges, schools and churches. Shared across every branch — an institution is not a per-shop record.",
  columns: [
    { name: "name", type: "text", required: true, note: "Full name. Matched case-insensitively." },
    { name: "short_name", type: "text", note: "UCT, WITS, TUT. Must be unique when given." },
    { name: "type", type: "enum", enumValues: INSTITUTION_TYPES },
    {
      name: "price_group_code",
      type: "text",
      note: "Code of an existing price group. Blank means this institution is priced on its own.",
    },
    { name: "is_active", type: "boolean" },
    { name: "notes", type: "text" },
  ],
  naturalKeys: [["short_name"], ["name"]],
  example: {
    name: "University of the Witwatersrand",
    short_name: "WITS",
    type: "traditional_university",
    price_group_code: "GRP-A",
    is_active: "TRUE",
    notes: "",
  },
};

const faculties: ImportTemplate = {
  entity: "faculties",
  title: "Faculty colours",
  description:
    "The colour a faculty's hood or trim is made in. The colour NAME is authoritative; the hex is an optional swatch for the admin screen and is never the source of truth.",
  columns: [
    { name: "institution_short_name", type: "text", required: true },
    { name: "faculty_name", type: "text", required: true },
    { name: "colour_name", type: "text", note: "As the supplier writes it — 'Adonis Blue', 'Buttercup'." },
    { name: "colour_hex", type: "text", note: "Optional, #RRGGBB. Leave blank rather than guessing one." },
    { name: "is_active", type: "boolean" },
    { name: "notes", type: "text" },
  ],
  naturalKeys: [["institution_short_name", "faculty_name"]],
  example: {
    institution_short_name: "WITS",
    faculty_name: "Commerce, Law and Management",
    colour_name: "Adonis Blue",
    colour_hex: "",
    is_active: "TRUE",
    notes: "",
  },
};

const regaliaSpecs: ImportTemplate = {
  entity: "regalia_specs",
  title: "Regalia specifications",
  description:
    "The prose description staff read off the sheet — what a given qualification's gown, hood and cap look like. Free text on purpose: nothing parses these.",
  columns: [
    { name: "institution_short_name", type: "text", required: true },
    { name: "academic_level", type: "text", note: "As that institution words it. Blank where the spec is keyed by qualification code instead." },
    { name: "garment_type", type: "text" },
    { name: "qualification_code", type: "text" },
    { name: "spec_text", type: "text", required: true },
    { name: "colour_codes", type: "text" },
    { name: "source", type: "text", note: "Which sheet or page this came from." },
  ],
  naturalKeys: [
    ["institution_short_name", "qualification_code"],
    ["institution_short_name", "academic_level", "garment_type"],
  ],
  example: {
    institution_short_name: "WITS",
    academic_level: "Bachelor",
    garment_type: "hood",
    qualification_code: "",
    spec_text: "Black gown, hood lined in faculty colour, black mortarboard with black tassel.",
    colour_codes: "",
    source: "Wits regalia sheet",
  },
};

const products: ImportTemplate = {
  entity: "products",
  title: "Products",
  description: "The catalogue level above variants. A product is 'Bachelor Gown'; a variant is the size and fabric.",
  columns: [
    { name: "category_name", type: "text", required: true },
    { name: "product_name", type: "text", required: true },
    { name: "is_sellable", type: "boolean" },
    { name: "is_hireable", type: "boolean" },
    { name: "tax_class", type: "enum", enumValues: TAX_CLASSES, note: "VAT is currently off; the field stays configurable per product." },
    { name: "is_active", type: "boolean" },
    { name: "description", type: "text" },
  ],
  naturalKeys: [["category_name", "product_name"]],
  example: {
    category_name: "Gowns",
    product_name: "Bachelor Gown",
    is_sellable: "TRUE",
    is_hireable: "TRUE",
    tax_class: "standard",
    is_active: "TRUE",
    description: "",
  },
};

const productVariants: ImportTemplate = {
  entity: "product_variants",
  title: "Product variants",
  description:
    "A physical bin: one garment in one size, fabric, cut and colour. Institution and faculty are captured on the sale, not here — a variant is what sits on a shelf.",
  columns: [
    { name: "sku", type: "text", note: "Optional. When present it identifies the row on re-import." },
    { name: "category_name", type: "text", required: true },
    { name: "product_name", type: "text", required: true },
    { name: "garment_type", type: "enum", enumValues: GARMENT_TYPES },
    { name: "academic_level", type: "text" },
    { name: "size", type: "text" },
    { name: "type", type: "text", note: "The cut — Oxford, Cambridge. Not the fabric." },
    { name: "fabric", type: "text", note: "Polyester, cashmere. Priced differently, so it must be filled in." },
    { name: "colour", type: "text" },
    { name: "hood_style", type: "enum", enumValues: HOOD_STYLES },
    { name: "trim", type: "enum", enumValues: GARMENT_TRIMS },
    { name: "faculty_institution_short_name", type: "text", note: "Only for a variant made for one faculty. Almost always blank." },
    { name: "faculty_name", type: "text" },
    { name: "is_made_to_order", type: "boolean" },
    { name: "is_stock_tracked", type: "boolean", note: "FALSE for made-to-order — there is no bin to take it from." },
    { name: "sale_price", type: "money", note: MONEY_RULE },
    { name: "hire_price", type: "money" },
    { name: "deposit", type: "money" },
    { name: "replacement_value", type: "money", note: "What it costs to replace if lost. Used to settle a hire." },
    { name: "reorder_point", type: "integer" },
    { name: "is_active", type: "boolean" },
  ],
  naturalKeys: [
    ["sku"],
    [
      "product_name",
      "garment_type",
      "size",
      "type",
      "fabric",
      "colour",
      "academic_level",
    ],
  ],
  example: {
    sku: "GWN-BACH-L-POLY",
    category_name: "Gowns",
    product_name: "Bachelor Gown",
    garment_type: "gown",
    academic_level: "Bachelor",
    size: "L",
    type: "Cambridge",
    fabric: "Polyester",
    colour: "Black",
    hood_style: "",
    trim: "none",
    faculty_institution_short_name: "",
    faculty_name: "",
    is_made_to_order: "FALSE",
    is_stock_tracked: "TRUE",
    sale_price: "800.00",
    hire_price: "250.00",
    deposit: "250.00",
    replacement_value: "1200.00",
    reorder_point: "5",
    is_active: "TRUE",
  },
};

const priceListItems: ImportTemplate = {
  entity: "price_list_items",
  title: "Price list items",
  description:
    "What a price list charges for a variant. A blank price falls through to the variant's own; a 0 is a real price of zero.",
  columns: [
    { name: "price_list_name", type: "text", required: true },
    {
      name: "branch_name",
      type: "text",
      note: "Blank means every branch, present and future — the normal case. Fill it in only for a price that applies to one shop.",
    },
    { name: "scope_type", type: "enum", enumValues: PRICE_SCOPE_TYPES },
    { name: "scope_value", type: "text", note: "A price group code, an institution short name, or blank for global." },
    { name: "effective_from", type: "date", required: true },
    { name: "effective_to", type: "date", note: "Blank means no end date. Inclusive — a list ending on the 30th applies on the 30th." },
    { name: "sku", type: "text", required: true },
    { name: "sale_price", type: "money", note: MONEY_RULE },
    { name: "hire_price", type: "money" },
    { name: "deposit", type: "money" },
  ],
  naturalKeys: [["price_list_name", "sku"]],
  example: {
    price_list_name: "Group A 2026",
    branch_name: "",
    scope_type: "institution_group",
    scope_value: "GRP-A",
    effective_from: "2026-01-01",
    effective_to: "",
    sku: "GWN-BACH-L-POLY",
    sale_price: "800.00",
    hire_price: "",
    deposit: "",
  },
};

const priceListItemTiers: ImportTemplate = {
  entity: "price_list_item_tiers",
  title: "Quantity breaks",
  description:
    "Bulk discounts. The highest min_qty at or below the quantity ordered wins. A blank price means this break sets no price of its own and falls through to the item.",
  columns: [
    { name: "price_list_name", type: "text", required: true },
    { name: "sku", type: "text", required: true },
    { name: "min_qty", type: "integer", required: true, note: "Applies from this quantity upwards. At least 1." },
    { name: "sale_price", type: "money", note: MONEY_RULE },
  ],
  naturalKeys: [["price_list_name", "sku", "min_qty"]],
  example: {
    price_list_name: "Pre-school 2026",
    sku: "GWN-PRE-STD",
    min_qty: "10",
    sale_price: "160.00",
  },
};

/**
 * Stock is a ledger (CLAUDE.md rule 4), so this template does NOT overwrite
 * `stock_levels`. It is a stock count: the importer works out the difference
 * between the counted figure and the derived level, and writes one adjustment
 * movement per variant that differs. The levels then follow from the ledger the
 * way they always do.
 *
 * The brief's §6.8 asked for a `stock_levels.csv` that sets the quantity
 * directly. That would be a client UPDATE on a derived column, which rule 4
 * forbids outright and which would leave the ledger disagreeing with the level
 * with no record of who changed it or why.
 */
const stockCounts: ImportTemplate = {
  entity: "stock_counts",
  title: "Stock count",
  description:
    "A counted quantity per variant. Importing writes an adjustment movement for each variant whose count differs from the system — it never overwrites a level, because levels are derived from the ledger.",
  columns: [
    { name: "sku", type: "text", required: true },
    { name: "branch_name", type: "text", required: true },
    { name: "qty_counted", type: "integer", required: true, note: "What is physically on the shelf." },
    { name: "reason", type: "text", note: "Why the count differs. Recorded on the adjustment movement." },
    {
      name: "qty_on_hand",
      type: "integer",
      readOnly: true,
      note: "The system's current figure. Exported for comparison, ignored on import.",
    },
    { name: "qty_reserved", type: "integer", readOnly: true },
    { name: "qty_on_hire", type: "integer", readOnly: true },
    { name: "qty_available", type: "integer", readOnly: true, note: "Derived: on hand less reserved and on hire." },
  ],
  naturalKeys: [["sku", "branch_name"]],
  example: {
    sku: "GWN-BACH-L-POLY",
    branch_name: "EBC GOWNS FLORIDA",
    qty_counted: "34",
    reason: "Monthly count",
    qty_on_hand: "36",
    qty_reserved: "0",
    qty_on_hire: "2",
    qty_available: "34",
  },
};

export const IMPORT_TEMPLATES: readonly ImportTemplate[] = [
  institutions,
  faculties,
  regaliaSpecs,
  products,
  productVariants,
  priceListItems,
  priceListItemTiers,
  stockCounts,
] as const;

export function templateFor(entity: string): ImportTemplate {
  const template = IMPORT_TEMPLATES.find((t) => t.entity === entity);
  if (template === undefined) throw new Error(`No import template for "${entity}"`);
  return template;
}

/** The columns a file may set — everything except the read-only ones. */
export function writableColumns(template: ImportTemplate): readonly ColumnDef[] {
  return template.columns.filter((column) => column.readOnly !== true);
}

/** Header row for a blank template or an export. Read-only columns included. */
export function templateHeaders(template: ImportTemplate): readonly string[] {
  return template.columns.map((column) => column.name);
}

/** Coerces one cell according to its column definition. */
export function coerceCell(column: ColumnDef, raw: string): CellResult<CellValue> {
  switch (column.type) {
    case "money":
      return parseMoneyCell(raw);
    case "integer":
      return parseIntegerCell(raw);
    case "boolean":
      return parseBooleanCell(raw);
    case "date":
      return parseDateCell(raw);
    case "enum":
      return parseEnumCell(raw, column.enumValues ?? []);
    case "text":
      return parseTextCell(raw);
  }
}
