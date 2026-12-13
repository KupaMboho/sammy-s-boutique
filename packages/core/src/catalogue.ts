/**
 * Catalogue reference data and the seed-catalogue parser.
 *
 * The seed (`packages/core/seed/products.csv`) comes from Sammy's handwritten
 * supplier list. Sell prices are confirmed; costs and pack sizes are not, so every
 * seeded product carries `needsReview` until she confirms it in the app (PLAN.md §3,
 * DECISIONS.md ADR-006). Missing values stay missing: a product without a confirmed
 * sell price is imported but cannot be sold, rather than being given a guess.
 */

import { parseBooleanCell, parseCsv, parseIntegerCell, parseMoneyCell, parseTextCell } from "./csv";
import type { CellResult, CsvRow } from "./csv";
import type { Cents } from "./money";

export const CATEGORY_KEYS = [
  "gels",
  "prep_bonding",
  "acrylic",
  "tools",
  "files_brushes",
  "tips",
  "nail_art",
  "other",
] as const;

export type CategoryKey = (typeof CATEGORY_KEYS)[number];

/** Display names, in the order the Sell screen's filter chips show them. */
export const CATEGORY_LABELS: Record<CategoryKey, string> = {
  gels: "Gels",
  prep_bonding: "Prep & bonding",
  acrylic: "Acrylic",
  tools: "Tools",
  files_brushes: "Files & brushes",
  tips: "Tips",
  nail_art: "Nail art",
  other: "Other",
};

export function isCategoryKey(value: string): value is CategoryKey {
  return (CATEGORY_KEYS as readonly string[]).includes(value);
}

export interface SeedProduct {
  /** 1-based line in the CSV, for error messages. */
  readonly line: number;
  readonly name: string;
  readonly brandCode: string | null;
  readonly category: CategoryKey;
  readonly variant: string | null;
  /** null = price to confirm; the product cannot be sold until it is set. */
  readonly sellPriceUsdCents: Cents | null;
  /** A multi-buy rule ("2 for $1.00"), or null. Both parts or neither. */
  readonly multiBuy: { readonly qty: number; readonly priceUsdCents: Cents } | null;
  /** Supplier list cost per unit in ZAR cents, or null when unknown. */
  readonly listCostZarCents: Cents | null;
  /** Units per pack bought; null when unknown (the app treats it as 1 and flags it). */
  readonly packSize: number | null;
  readonly needsReview: boolean;
  readonly reviewNote: string | null;
}

export interface SeedParseResult {
  readonly products: readonly SeedProduct[];
  /** Human-readable, one per problem, each naming the CSV line. */
  readonly errors: readonly string[];
}

export const SEED_COLUMNS = [
  "name",
  "brand_code",
  "category",
  "variant",
  "sell_price_usd",
  "multibuy_qty",
  "multibuy_price_usd",
  "supplier_cost_zar",
  "pack_size",
  "needs_review",
  "review_note",
] as const;

/**
 * Parses the seed CSV. All-or-nothing by design: the caller imports only when
 * `errors` is empty, because a half-imported catalogue is worse than none.
 */
export function parseSeedCatalogue(text: string): SeedParseResult {
  const parsed = parseCsv(text);
  const errors: string[] = [];

  const missing = SEED_COLUMNS.filter((column) => !parsed.headers.includes(column));
  if (missing.length > 0) {
    return { products: [], errors: [`Missing column(s): ${missing.join(", ")}`] };
  }

  const products: SeedProduct[] = [];
  const seenNames = new Set<string>();

  parsed.rows.forEach((row, index) => {
    const line = parsed.lineNumbers[index] ?? index + 2;
    const rowErrors: string[] = [];
    const take = <T>(
      column: (typeof SEED_COLUMNS)[number],
      parse: (raw: string) => CellResult<T>,
    ): T | null => {
      const result = parse(cell(row, column));
      if (!result.ok) {
        rowErrors.push(`Line ${line}, ${column}: ${result.error}`);
        return null;
      }
      return result.value;
    };

    const name = take("name", parseTextCell);
    const brandCode = take("brand_code", parseTextCell);
    const categoryRaw = take("category", parseTextCell);
    const variant = take("variant", parseTextCell);
    const sellPriceUsdCents = take("sell_price_usd", parseMoneyCell);
    const multiBuyQty = take("multibuy_qty", parseIntegerCell);
    const multiBuyPrice = take("multibuy_price_usd", parseMoneyCell);
    const listCostZarCents = take("supplier_cost_zar", parseMoneyCell);
    const packSize = take("pack_size", parseIntegerCell);
    const needsReview = take("needs_review", parseBooleanCell);
    const reviewNote = take("review_note", parseTextCell);

    if (name === null && rowErrors.length === 0) rowErrors.push(`Line ${line}, name: required`);
    if (name !== null) {
      const key = name.toLowerCase();
      if (seenNames.has(key)) rowErrors.push(`Line ${line}, name: "${name}" appears twice`);
      seenNames.add(key);
    }

    let category: CategoryKey = "other";
    if (categoryRaw !== null) {
      if (isCategoryKey(categoryRaw)) category = categoryRaw;
      else
        rowErrors.push(
          `Line ${line}, category: "${categoryRaw}" is not one of ${CATEGORY_KEYS.join(", ")}`,
        );
    }

    if ((multiBuyQty === null) !== (multiBuyPrice === null)) {
      rowErrors.push(
        `Line ${line}, multi-buy: give both multibuy_qty and multibuy_price_usd, or neither`,
      );
    } else if (multiBuyQty !== null && multiBuyQty < 2) {
      rowErrors.push(`Line ${line}, multibuy_qty: must be 2 or more`);
    } else if (
      multiBuyQty !== null &&
      multiBuyPrice !== null &&
      sellPriceUsdCents !== null &&
      multiBuyPrice >= multiBuyQty * sellPriceUsdCents
    ) {
      rowErrors.push(
        `Line ${line}, multibuy_price_usd: must be less than ${multiBuyQty} x the single price`,
      );
    }

    if (packSize !== null && packSize < 1)
      rowErrors.push(`Line ${line}, pack_size: must be 1 or more`);

    if (rowErrors.length > 0 || name === null) {
      errors.push(...rowErrors);
      return;
    }

    products.push({
      line,
      name,
      brandCode,
      category,
      variant,
      sellPriceUsdCents,
      multiBuy:
        multiBuyQty !== null && multiBuyPrice !== null
          ? { qty: multiBuyQty, priceUsdCents: multiBuyPrice }
          : null,
      listCostZarCents,
      packSize,
      // Anything unknown forces review, whatever the column says.
      needsReview:
        (needsReview ?? false) ||
        sellPriceUsdCents === null ||
        listCostZarCents === null ||
        packSize === null,
      reviewNote,
    });
  });

  return { products, errors };
}

function cell(row: CsvRow, column: string): string {
  return row[column] ?? "";
}

/** True when a product can go in a cart: it has a confirmed, positive sell price. */
export function isSellable(product: {
  readonly sellPriceUsdCents: Cents | null;
  readonly isActive: boolean;
}): boolean {
  return product.isActive && product.sellPriceUsdCents !== null && product.sellPriceUsdCents > 0;
}
