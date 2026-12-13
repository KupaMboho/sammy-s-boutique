/**
 * Zod schemas for the forms Sammy fills in. Each takes the raw strings from the
 * text fields and gives back cents and integers, or a plain-English error per
 * field. The screens show `fieldErrors`; nothing else parses form input.
 */

import { z } from "zod";
import { CATEGORY_KEYS } from "./catalogue";
import { parseRate } from "./fx";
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

export const EXPENSE_CATEGORIES = [
  "transport",
  "data_airtime",
  "packaging",
  "stock_transport",
  "other",
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  transport: "Transport",
  data_airtime: "Data & airtime",
  packaging: "Packaging",
  stock_transport: "Stock transport",
  other: "Other",
};

const isoDate = (label: string) =>
  z
    .string()
    .transform((v) => v.trim())
    .refine(
      (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)),
      `${label}: use the form 2026-12-13`,
    );

const requiredMoney = (label: string) =>
  optionalMoney(label).refine((v) => v !== null, `${label}: required`);

export const expenseFormSchema = z.object({
  spentOn: isoDate("Date"),
  category: z.enum(EXPENSE_CATEGORIES),
  amountUsd: requiredMoney("Amount").refine((v) => (v ?? 0) > 0, "Amount: more than 0"),
  method: z.string().transform(blankToNull),
  note: z.string().transform(blankToNull),
});
export type ExpenseFormInput = z.input<typeof expenseFormSchema>;
export type ExpenseForm = z.output<typeof expenseFormSchema>;

export const supplierFormSchema = z.object({
  name: z
    .string()
    .transform((v) => v.trim())
    .pipe(z.string().min(1, "Name: required")),
  country: z.string().transform(blankToNull),
  contactName: z.string().transform(blankToNull),
  phone: z.string().transform(blankToNull),
  notes: z.string().transform(blankToNull),
});
export type SupplierFormInput = z.input<typeof supplierFormSchema>;
export type SupplierForm = z.output<typeof supplierFormSchema>;

export const customerFormSchema = z.object({
  name: z
    .string()
    .transform((v) => v.trim())
    .pipe(z.string().min(1, "Name: required")),
  phone: z.string().transform(blankToNull),
  businessName: z.string().transform(blankToNull),
  notes: z.string().transform(blankToNull),
});
export type CustomerFormInput = z.input<typeof customerFormSchema>;
export type CustomerForm = z.output<typeof customerFormSchema>;

/** Paying a lay-by or credit balance: an amount in dollars, more than zero. */
export const paymentFormSchema = z.object({
  amount: requiredMoney("Amount")
    .refine((v) => (v ?? 0) > 0, "Amount: more than 0")
    .transform((v) => v ?? 0),
  reference: z.string().transform(blankToNull),
});
export type PaymentFormInput = z.input<typeof paymentFormSchema>;
export type PaymentForm = z.output<typeof paymentFormSchema>;

/** An optional due date for a lay-by or credit sale: blank, or a real YYYY-MM-DD date. */
export const dueDateSchema = z
  .string()
  .transform((v) => v.trim())
  .refine(
    (v) =>
      v === "" || (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))),
    "Due date: use the form 2026-12-31, or leave it blank",
  )
  .transform((v) => (v === "" ? null : v));

/** The purchase header: date, rate (e.g. "18.25") and extra costs in rand. */
export const purchaseHeaderSchema = z.object({
  purchasedOn: isoDate("Date"),
  rate: z.string().transform((raw, ctx) => {
    try {
      return parseRate(raw);
    } catch {
      ctx.addIssue({ code: "custom", message: "Rate: rand per dollar, like 18.25" });
      return z.NEVER;
    }
  }),
  extraCostsZar: optionalMoney("Extra costs").transform((v) => v ?? 0),
  note: z.string().transform(blankToNull),
});
export type PurchaseHeaderInput = z.input<typeof purchaseHeaderSchema>;

/** One purchase line's typed fields. Packs and loose units default to 0. */
export const purchaseLineSchema = z
  .object({
    packs: optionalCount("Packs", 0).transform((v) => v ?? 0),
    packSize: optionalCount("Pack size", 1).refine((v) => v !== null, "Pack size: required"),
    looseUnits: optionalCount("Loose units", 0).transform((v) => v ?? 0),
    unitCostZar: requiredMoney("Cost each"),
  })
  .refine((l) => l.packs * (l.packSize ?? 1) + l.looseUnits > 0, {
    message: "Enter packs or loose units",
    path: ["packs"],
  });
export type PurchaseLineFormInput = z.input<typeof purchaseLineSchema>;
