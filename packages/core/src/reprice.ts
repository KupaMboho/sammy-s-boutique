/**
 * Re-pricing a cart once the customer is known.
 *
 * Prices are resolved when the product grid is drawn, and at that moment nobody
 * knows who is buying. An institution's negotiated rate (ADR-016) therefore
 * cannot be applied until a customer is chosen at checkout — which is the one
 * point in the flow where the price of something already in the basket may
 * legitimately change.
 *
 * That is a dangerous thing to do quietly, so this returns the changes as well
 * as the lines. A cashier who watches a total move must be told why, or the next
 * thing they do is call the office.
 *
 * Pure and tested, per CLAUDE.md: it decides money.
 */

import { type Cents, formatZar } from "./money";

export interface RepricableLine {
  /** Null on a fee line, which no price list prices. */
  readonly variantId: string | null;
  /** A hire line must be quoted the hire price, not the sale price. */
  readonly kind?: "sale" | "hire" | "fee";
  /**
   * How many, so a quantity break can be applied. Absent is treated as 1 —
   * the safe reading, since it can only ever fail to find a discount rather
   * than invent one.
   */
  readonly qty?: number;
  readonly description: string;
  readonly unitPriceCents: Cents;
  readonly depositCentsPerUnit?: Cents;
}

/** What a price list says a variant costs. Null fields mean "not overridden". */
export interface RepriceQuote {
  readonly unitPriceCents: Cents | null;
  readonly depositCentsPerUnit: Cents | null;
}

export interface PriceChange {
  readonly variantId: string | null;
  readonly description: string;
  readonly fromUnitPriceCents: Cents;
  readonly toUnitPriceCents: Cents;
}

export interface RepriceResult<T extends RepricableLine> {
  readonly lines: readonly T[];
  /** Only lines whose unit price actually moved, for showing the cashier. */
  readonly changes: readonly PriceChange[];
  readonly changedTotalCents: Cents;
}

/**
 * Applies an institution's prices to what is already in the basket.
 *
 * `quoteFor` returns the institution's price for a variant, or null when it does
 * not price that variant — in which case the line is left exactly as it is.
 * A returned price of 0 is a real price and is applied; only null means "no
 * opinion".
 *
 * Deliberately does not touch discounts. A manager-approved discount was granted
 * against a specific figure with a reason recorded (OQ26); silently re-basing it
 * on a new price would change an authorised amount without a second approval.
 */
export function repriceLines<T extends RepricableLine>(
  lines: readonly T[],
  quoteFor: (variantId: string, kind: "sale" | "hire", quantity: number) => RepriceQuote | null,
): RepriceResult<T> {
  const changes: PriceChange[] = [];
  let changedTotalCents = 0;

  const repriced = lines.map((line) => {
    // A fee has no negotiated rate — an alteration charge is the figure someone
    // typed and a manager approved, and re-pricing it would silently overwrite
    // a deliberate amount. Checked on kind as well as variant so the guarantee
    // holds even if a fee ever carries a variant for reporting.
    if (line.variantId === null || line.kind === "fee") return line;

    const quote = quoteFor(line.variantId, line.kind ?? "sale", line.qty ?? 1);
    if (quote === null) return line;

    const nextUnit = quote.unitPriceCents ?? line.unitPriceCents;
    const nextDeposit = quote.depositCentsPerUnit ?? line.depositCentsPerUnit;

    const unitMoved = nextUnit !== line.unitPriceCents;
    const depositMoved = nextDeposit !== line.depositCentsPerUnit;
    if (!unitMoved && !depositMoved) return line;

    if (unitMoved) {
      changes.push({
        variantId: line.variantId,
        description: line.description,
        fromUnitPriceCents: line.unitPriceCents,
        toUnitPriceCents: nextUnit,
      });
      changedTotalCents += nextUnit - line.unitPriceCents;
    }

    return {
      ...line,
      unitPriceCents: nextUnit,
      ...(nextDeposit === undefined ? {} : { depositCentsPerUnit: nextDeposit }),
    };
  });

  return { lines: repriced, changes, changedTotalCents };
}

/**
 * One sentence a cashier can read at a glance.
 *
 * Says the direction as well as the count, because "3 prices changed" invites
 * the question this answers.
 */
export function repriceSummary(result: RepriceResult<RepricableLine>, institutionName: string): string | null {
  if (result.changes.length === 0) return null;
  const n = result.changes.length;
  const moved = Math.abs(result.changedTotalCents);
  // The figure, not just the direction. "The total is lower" invites the
  // question "by how much?" from the customer standing there, and the cashier
  // should not have to work it out from the old total they can no longer see.
  const direction = result.changedTotalCents < 0 ? "less" : "more";
  return `${n} price${n === 1 ? "" : "s"} updated for ${institutionName} — ${formatZar(moved)} ${direction} in total.`;
}
