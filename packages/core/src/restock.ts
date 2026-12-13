/**
 * The restock list: every active product at or below its reorder level, with the
 * packs to order, as a WhatsApp message Sammy can send her supplier.
 */

import type { Cents } from "./money";
import { formatZar } from "./money";
import { isLowStock, suggestedPacks } from "./stock";

export interface RestockCandidate {
  readonly name: string;
  readonly variant: string | null;
  readonly onHand: number;
  readonly level: number;
  readonly packSize: number;
  readonly listCostZarCents: Cents | null;
}

export interface RestockItem extends RestockCandidate {
  readonly packs: number;
  readonly units: number;
  /** packs × pack size × list cost, or null when the cost is unknown. */
  readonly estimateZarCents: Cents | null;
}

export interface RestockList {
  readonly items: readonly RestockItem[];
  /** Sum of the known estimates. */
  readonly estimateZarCents: Cents;
  /** How many items have no list cost, so the total leaves them out. */
  readonly unknownCostCount: number;
}

export function buildRestockList(candidates: readonly RestockCandidate[]): RestockList {
  const items = candidates
    .filter((c) => isLowStock(c.onHand, c.level))
    .map((c) => {
      const packs = suggestedPacks(c.onHand, c.level, c.packSize);
      const units = packs * c.packSize;
      return {
        ...c,
        packs,
        units,
        estimateZarCents: c.listCostZarCents === null ? null : units * c.listCostZarCents,
      };
    })
    .sort((a, b) => a.onHand - a.level - (b.onHand - b.level) || a.name.localeCompare(b.name));
  return {
    items,
    estimateZarCents: items.reduce((s, i) => s + (i.estimateZarCents ?? 0), 0),
    unknownCostCount: items.filter((i) => i.estimateZarCents === null).length,
  };
}

/** Plain text for WhatsApp. `date` is already formatted for display. */
export function restockText(list: RestockList, businessName: string, date: string): string {
  const out = [`*${businessName}: order list* (${date})`, ""];
  for (const item of list.items) {
    const name = item.variant ? `${item.name} (${item.variant})` : item.name;
    const packs =
      item.packSize > 1
        ? `${item.packs} ${item.packs === 1 ? "pack" : "packs"} of ${item.packSize}`
        : `${item.units}`;
    out.push(`• ${name}: ${packs}`);
  }
  if (list.items.length > 0 && list.estimateZarCents > 0) {
    out.push("", `Estimated: ${formatZar(list.estimateZarCents)}`);
    if (list.unknownCostCount > 0) {
      out.push(`(${list.unknownCostCount} without a price)`);
    }
  }
  return out.join("\n");
}
