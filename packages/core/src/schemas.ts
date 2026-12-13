/**
 * Zod schemas for the forms Sammy fills in. Each takes the raw strings from the
 * text fields and gives back cents and integers, or a plain-English error per
 * field. The screens show `fieldErrors`; nothing else parses form input.
 */

import { z } from "zod";
import { CATEGORY_KEYS } from "./catalogue";
import { parseAmountToCents } from "./money";
import { isValidMultiBuy } from "./pricing";

const blankToNull = (value: string): string | null => {
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
};

/** "" → null, "2.50" / "$2.50" → 250; anything else is an error on that field. */
const optionalMoney = (label: string) =>
  z.string().transform((raw, ctx) => {
    const value = blankToNull(raw);
    if (value === null) return null;
    try {
      const cents = parseAmountToCents(value);
      if (cents < 0) throw new Error("negative");
      return cents;
    } catch {
      ctx.addIssue({ code: "custom", message: `${label}: enter an amount like 2.50` });
      return z.NEVER;
    }
  });

const optionalCount = (label: string, min: number) =>
  z.string().transform((raw, ctx) => {
    const value = blankToNull(raw);
    if (value === null) return null;
    if (!/^\d+$/.test(value) || Number(value) < min) {
      ctx.addIssue({ code: "custom", message: `${label}: enter a whole number, ${min} or more` });
      return z.NEVER;
    }
    return Number(value);
  });

export const productFormSchema = z
  .object({
    name: z
      .string()
      .transform((v) => v.trim())
      .pipe(z.string().min(1, "Name: required").max(80, "Name: 80 characters at most")),
    variant: z.string().transform(blankToNull),
    category: z.enum(CATEGORY_KEYS),
    sellPrice: optionalMoney("Sell price"),
    multiBuyQty: optionalCount("Multi-buy quantity", 2),
    multiBuyPrice: optionalMoney("Multi-buy price"),
    listCostZar: optionalMoney("Supplier cost"),
    packSize: optionalCount("Pack size", 1),
    reorderLevel: optionalCount("Reorder level", 0),
    needsReview: z.boolean(),
  })
  .superRefine((form, ctx) => {
    const qty = form.multiBuyQty;
    const price = form.multiBuyPrice;
    if ((qty === null) !== (price === null)) {
      ctx.addIssue({
        code: "custom",
        path: ["multiBuyPrice"],
        message: "Multi-buy: fill in both the quantity and the price, or neither",
      });
    } else if (
      qty !== null &&
      price !== null &&
      !isValidMultiBuy({ qty, priceUsdCents: price }, form.sellPrice)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["multiBuyPrice"],
        message: `Multi-buy: ${qty} must cost less than ${qty} singles`,
      });
    }
  });

export type ProductFormInput = z.input<typeof productFormSchema>;
export type ProductForm = z.output<typeof productFormSchema>;

export const openingCountSchema = z.object({
  qty: optionalCount("Count", 1).refine((v) => v !== null, "Count: required"),
  unitCostUsd: optionalMoney("Cost each"),
});

export type OpeningCountInput = z.input<typeof openingCountSchema>;

/** First message per field, for showing under each input. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    out[key] ??= issue.message;
  }
  return out;
}
