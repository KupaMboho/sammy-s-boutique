import { describe, expect, it } from "vitest";
import { buildReceiptStore } from "../lib/checkout/receiptStore";
import type { StoreRow } from "../lib/useStore";

const LOGO = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==";

function row(overrides: Partial<StoreRow> = {}): StoreRow {
  return {
    id: "s1",
    trading_name: "EBC GOWNS FLORIDA",
    address_line1: "28 Goldman Street",
    address_line2: "Florida",
    city: "Roodepoort",
    postal_code: "1710",
    phone_mobile: "065 500 8302",
    phone_landline: "010 500 8302",
    email: "florida@ebcgowns.co.za",
    website: "www.ebcgowns.co.za",
    registration_number: null,
    vat_number: null,
    is_vat_registered: 0,
    logo_data_uri: LOGO,
    receipt_footer: null,
    ...overrides,
  } as StoreRow;
}

describe("buildReceiptStore", () => {
  it("carries the branch logo through to the document", () => {
    // The reprint path used to keep its own copy of this mapping with
    // `logoDataUri: null` hardcoded, so a reprinted receipt lost the logo the
    // original had. Both paths go through here now.
    expect(buildReceiptStore(row()).logoDataUri).toBe(LOGO);
  });

  it("falls back to no logo rather than failing when the branch has none", () => {
    expect(buildReceiptStore(row({ logo_data_uri: null })).logoDataUri).toBeNull();
  });

  it("falls back safely when the store row has not loaded yet", () => {
    const store = buildReceiptStore(null);
    expect(store.logoDataUri).toBeNull();
    // The visible tell that the row is missing, not just the logo.
    expect(store.tradingName).toBe("EBC HOLDINGS");
  });

  it("maps the branch identity a customer's copy depends on", () => {
    const store = buildReceiptStore(row());
    expect(store.tradingName).toBe("EBC GOWNS FLORIDA");
    expect(store.email).toBe("florida@ebcgowns.co.za");
    expect(store.isVatRegistered).toBe(false);
  });
});
