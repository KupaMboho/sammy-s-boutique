/**
 * Cart totals and tender math — the sell screen's hot path (BRIEF §7.1). Pure and
 * tested here rather than computed inline in the RN UI, per CLAUDE.md: "if it
 * calculates money, it belongs in packages/core."
 *
 * Phase 4 adds hire lines alongside sale lines. `kind` defaults to "sale" when
 * omitted, so every Phase 3 call site (and every existing test) keeps behaving
 * exactly as before — this is additive, not a rewrite of the sale path.
 *
 * A hire line's deposit is real cash collected at the counter but is a liability,
 * not revenue (CLAUDE.md domain notes) — the DB's validate_transaction_totals()
 * trigger (20260826120400_sales.sql) treats `total_cents` as inclusive of the
 * deposit while `subtotal_cents` stays revenue-only, so `depositTotalCents` here
 * is broken out separately but still rolled into `totalCents` to match exactly
 * what `payments` must sum to.
 */

import { type Cents, addCents, applyBasisPoints, assertNonNegative, multiplyCents, subtractCents } from "./money";

export interface CartLineInput {
  /**
   * Null only for a `fee` line — money with no product behind it, such as an
   * alteration. `txn_lines_variant_ck` permits that for fee and delivery lines
   * and nothing else, so anything sold or hired still names its variant.
   */
  readonly variantId: string | null;
  readonly description: string;
  readonly qty: number;
  readonly unitPriceCents: Cents;
  readonly discountCents: Cents;
  /** VAT is currently off store-wide (B2) — pass 0 until the store record says otherwise. */
  readonly taxRateBp: number;
  /** Defaults to "sale" — omit entirely for a plain sale line. */
  readonly kind?: "sale" | "hire" | "fee";
  /**
   * Required on a fee line and meaningless elsewhere: the database enforces
   * `line_type = 'fee'` exactly when `fee_kind` is set.
   */
  readonly feeKind?: "late" | "damage" | "loss" | "delivery" | "other";
  /** Hire lines only. The per-unit deposit held for this line (product_variants.deposit_cents). */
  readonly depositCentsPerUnit?: Cents;
}

export interface CartLine extends CartLineInput {
  readonly taxCents: Cents;
  readonly lineTotalCents: Cents;
  /** depositCentsPerUnit * qty for a hire line; 0 for a sale line. */
  readonly depositCents: Cents;
}

export interface CartTotals {
  readonly lines: readonly CartLine[];
  readonly subtotalCents: Cents;
  readonly discountCents: Cents;
  readonly taxCents: Cents;
  readonly depositTotalCents: Cents;
  /** subtotal - discount + tax + deposit — inclusive of deposit, matching what payments must sum to. */
  readonly totalCents: Cents;
}

/** Tax is computed on the discounted amount — a 100%-off line owes no tax on nothing. */
export function computeCartTotals(inputs: readonly CartLineInput[]): CartTotals {
  const lines = inputs.map((input): CartLine => {
    if (!Number.isInteger(input.qty) || input.qty <= 0) {
      throw new RangeError(`qty must be a positive integer, got ${input.qty}`);
    }
    assertNonNegative(input.unitPriceCents, "unitPriceCents");
    assertNonNegative(input.discountCents, "discountCents");

    const gross = multiplyCents(input.unitPriceCents, input.qty);
    if (input.discountCents > gross) {
      throw new RangeError(`discountCents (${input.discountCents}) exceeds line total (${gross})`);
    }
    const taxable = subtractCents(gross, input.discountCents);
    const taxCents = applyBasisPoints(taxable, input.taxRateBp);
    const depositCents =
      input.kind === "hire" && input.depositCentsPerUnit
        ? multiplyCents(input.depositCentsPerUnit, input.qty)
        : 0;

    return { ...input, taxCents, depositCents, lineTotalCents: addCents(taxable, taxCents) };
  });

  const subtotalCents = addCents(...lines.map((line) => multiplyCents(line.unitPriceCents, line.qty)));
  const discountCents = addCents(...lines.map((line) => line.discountCents));
  const taxCents = addCents(...lines.map((line) => line.taxCents));
  const depositTotalCents = addCents(...lines.map((line) => line.depositCents));
  const totalCents = addCents(...lines.map((line) => line.lineTotalCents), depositTotalCents);

  return { lines, subtotalCents, discountCents, taxCents, depositTotalCents, totalCents };
}

/**
 * A hire agreement is charged one flat deposit regardless of item count
 * (ADR-011), sourced from the currently-effective hire policy rather than
 * summed per line — `computeCartTotals`'s own `depositTotalCents` stays a sum
 * (still useful as each line's nominal collateral figure for settlement), so
 * this is the one place the flat, charged figure actually replaces it in the
 * grand total. Kept here rather than inlined at each call site so the two real
 * call sites (POS checkout screen, hireCheckout's commit) can't drift apart.
 */
export function applyFlatHireDeposit(
  totals: CartTotals,
  flatDepositCents: Cents,
): { readonly depositCents: Cents; readonly totalCents: Cents } {
  assertNonNegative(flatDepositCents, "flatDepositCents");
  return {
    depositCents: flatDepositCents,
    totalCents: addCents(subtractCents(totals.totalCents, totals.depositTotalCents), flatDepositCents),
  };
}

export interface TenderInput {
  /**
   * `account` settles from money already taken and held — a lay-buy paid off
   * in instalments, collected today.
   *
   * It is not new money and never touches the drawer: the cash-up counts
   * `cash` rows only, and each instalment was already counted in the shift
   * that received it. Without it, collecting a lay-buy would either have to
   * lie about the tender or count the same rands twice.
   *
   * Not offered at the payment screen — a cashier cannot choose it, because
   * there is nothing on account for an ordinary sale.
   */
  readonly method: "cash" | "card" | "eft" | "account";
  readonly amountCents: Cents;
  /** Cash only — what the customer physically handed over, before change. */
  readonly tenderedCents?: Cents;
}

export type TenderValidation =
  | { readonly kind: "ok"; readonly changeCents: Cents }
  | { readonly kind: "underpaid"; readonly shortfallCents: Cents }
  | { readonly kind: "overpaid"; readonly excessCents: Cents };

/**
 * Split payments are just multiple tender rows — this sums them and compares to
 * the total, so "cash + card" is not a special case, only two TenderInputs.
 */
export function validateTender(totalCents: Cents, payments: readonly TenderInput[]): TenderValidation {
  const paid = addCents(...payments.map((payment) => payment.amountCents));
  if (paid < totalCents) {
    return { kind: "underpaid", shortfallCents: subtractCents(totalCents, paid) };
  }
  if (paid > totalCents) {
    return { kind: "overpaid", excessCents: subtractCents(paid, totalCents) };
  }
  return { kind: "ok", changeCents: 0 };
}

/**
 * Change is owed only against cash actually tendered above what cash needed to
 * cover — a card payment is never "changed," it's simply declined for the wrong
 * amount by the terminal itself, outside this system's concern.
 */
export function computeCashChange(cashAmountDueCents: Cents, tenderedCents: Cents): Cents {
  assertNonNegative(cashAmountDueCents, "cashAmountDueCents");
  assertNonNegative(tenderedCents, "tenderedCents");
  if (tenderedCents < cashAmountDueCents) {
    throw new RangeError(
      `tendered (${tenderedCents}) is less than the cash amount due (${cashAmountDueCents})`,
    );
  }
  return subtractCents(tenderedCents, cashAmountDueCents);
}

/** Quick-cash suggestions: exact, then round up to the next R50/R100/R200 note. */
export function quickCashOptions(totalCents: Cents): readonly Cents[] {
  assertNonNegative(totalCents, "totalCents");
  const notes = [5_000, 10_000, 20_000]; // R50, R100, R200
  const roundUps = notes
    .map((note) => Math.ceil(totalCents / note) * note)
    .filter((amount) => amount > totalCents);
  return [totalCents, ...Array.from(new Set(roundUps)).sort((a, b) => a - b)];
}
