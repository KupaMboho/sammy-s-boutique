/**
 * How a variant is named, everywhere.
 *
 * Two gowns of the same size can carry different prices because their cut or
 * their fabric differs — an Oxford in cashmere is not an Oxford in polyester.
 * A label that stops at "Attorney Gowns — 42" therefore describes two different
 * products at two different prices identically.
 *
 * That is not only a display problem. The label is written into
 * `transaction_lines.description` and printed on the receipt, so an ambiguous
 * one is ambiguous permanently: a customer cannot tell what they bought, a
 * return cannot tell what came back, and no report can separate them.
 *
 * Shared so the grid, the picker, the cart, the receipt and the portal all say
 * the same thing about the same gown. Where each built its own, they disagreed.
 */

export interface VariantDescriptor {
  readonly productName?: string | null;
  readonly size?: string | null;
  /** The gown's cut — Oxford, Cambridge. */
  readonly type?: string | null;
  readonly academicLevel?: string | null;
  readonly colour?: string | null;
  /** Material — polyester, cashmere. Frequently the reason for a price gap. */
  readonly fabric?: string | null;
  /**
   * A hood's cording — plain, one cord, two cords.
   *
   * Not cosmetic: group A prices a degree hood at R380, R400 and R420 for
   * exactly these three, so a label that omits it shows a cashier three
   * identical tiles at three different prices.
   */
  readonly hoodStyle?: string | null;
  /** Silver, gold, pipping, lined — also priced differently. */
  readonly trim?: string | null;
}

/**
 * Enum values are stored snake_case and read badly on a shop floor.
 * "one_cord" becomes "one cord"; "none" is not worth saying at all, so it is
 * dropped rather than printed as a distinguishing feature.
 */
function humanise(value: string | null | undefined): string | null {
  if (!present(value)) return null;
  const cleaned = value.trim().toLowerCase();
  if (cleaned === "none" || cleaned === "plain") return null;
  return cleaned.replace(/_/g, " ");
}

function present(value: string | null | undefined): value is string {
  return typeof value === "string" && value.trim() !== "";
}

/**
 * Ordered so the parts that most often distinguish two otherwise identical
 * gowns come first after the size: a cashier scanning a list is looking for the
 * cut and the fabric, not the colour.
 *
 * `separator` differs by surface — " · " reads better in a dense tablet list,
 * " — " on a printed line — but the content never does.
 */
export function variantLabel(variant: VariantDescriptor, separator = " — "): string {
  const parts = [
    variant.productName,
    variant.size,
    variant.type,
    variant.fabric,
    humanise(variant.hoodStyle),
    humanise(variant.trim),
    variant.academicLevel,
    variant.colour,
  ].filter(present);

  // Never an empty string: a blank line on a receipt is worse than a vague one.
  return parts.length > 0 ? parts.join(separator) : "Unnamed item";
}

/** The same label without the product name, for lists already grouped by product. */
export function variantDetail(variant: VariantDescriptor, separator = " · "): string {
  const parts = [
    variant.size,
    variant.type,
    variant.fabric,
    humanise(variant.hoodStyle),
    humanise(variant.trim),
    variant.academicLevel,
    variant.colour,
  ].filter(present);
  return parts.length > 0 ? parts.join(separator) : "Standard";
}
