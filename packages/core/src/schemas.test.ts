import { describe, expect, it } from "vitest";
import {
  type ProductFormInput,
  customerFormSchema,
  dueDateSchema,
  fieldErrors,
  openingCountSchema,
  paymentFormSchema,
  productFormSchema,
} from "./schemas";

const base: ProductFormInput = {
  name: "  BG Acrylic Brush ",
  variant: "",
  category: "files_brushes",
  sellPrice: "2.00",
  multiBuyQty: "2",
  multiBuyPrice: "$3.00",
  listCostZar: "6",
  packSize: "12",
  reorderLevel: "",
  needsReview: false,
};

describe("productFormSchema", () => {
  it("turns form strings into cents and integers", () => {
    expect(productFormSchema.parse(base)).toEqual({
      name: "BG Acrylic Brush",
      variant: null,
      category: "files_brushes",
      sellPrice: 200,
      multiBuyQty: 2,
      multiBuyPrice: 300,
      listCostZar: 600,
      packSize: 12,
      reorderLevel: null,
      needsReview: false,
    });
  });

  it("allows an unknown price (to confirm)", () => {
    expect(
      productFormSchema.parse({ ...base, sellPrice: "", multiBuyQty: "", multiBuyPrice: "" }),
    ).toMatchObject({ sellPrice: null, multiBuyQty: null });
  });

  it("explains every bad field", () => {
    const result = productFormSchema.safeParse({
      ...base,
      name: " ",
      sellPrice: "two",
      packSize: "0",
      multiBuyPrice: "",
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    const errors = fieldErrors(result.error);
    expect(errors.name).toBe("Name: required");
    expect(errors.sellPrice).toMatch(/Sell price/);
    expect(errors.packSize).toMatch(/1 or more/);
  });

  it("rejects half a multi-buy and a multi-buy that saves nothing", () => {
    const half = productFormSchema.safeParse({ ...base, multiBuyPrice: "" });
    expect(half.success).toBe(false);
    const dear = productFormSchema.safeParse({ ...base, multiBuyPrice: "4.00" });
    expect(dear.success).toBe(false);
    if (!dear.success) expect(fieldErrors(dear.error).multiBuyPrice).toMatch(/less than 2 singles/);
  });
});

describe("openingCountSchema", () => {
  it("needs a count; cost is optional", () => {
    expect(openingCountSchema.parse({ qty: "12", unitCostUsd: "0.33" })).toEqual({
      qty: 12,
      unitCostUsd: 33,
    });
    expect(openingCountSchema.parse({ qty: "3", unitCostUsd: "" })).toEqual({
      qty: 3,
      unitCostUsd: null,
    });
    expect(openingCountSchema.safeParse({ qty: "", unitCostUsd: "" }).success).toBe(false);
    expect(openingCountSchema.safeParse({ qty: "0", unitCostUsd: "" }).success).toBe(false);
  });
});

describe("Phase 4 forms", () => {
  it("customer: trims, requires a name, blanks become null", () => {
    expect(
      customerFormSchema.parse({ name: " Rudo ", phone: " ", businessName: "Glam", notes: "" }),
    ).toEqual({ name: "Rudo", phone: null, businessName: "Glam", notes: null });
    expect(
      customerFormSchema.safeParse({ name: " ", phone: "", businessName: "", notes: "" }).success,
    ).toBe(false);
  });

  it("payment: dollars to cents, more than zero", () => {
    expect(paymentFormSchema.parse({ amount: "5.50", reference: "" })).toEqual({
      amount: 550,
      reference: null,
    });
    expect(paymentFormSchema.safeParse({ amount: "0", reference: "" }).success).toBe(false);
    expect(paymentFormSchema.safeParse({ amount: "", reference: "" }).success).toBe(false);
  });

  it("due date: blank or a real date", () => {
    expect(dueDateSchema.parse(" ")).toBeNull();
    expect(dueDateSchema.parse("2026-12-31")).toBe("2026-12-31");
    expect(dueDateSchema.safeParse("31/12/2026").success).toBe(false);
  });
});
