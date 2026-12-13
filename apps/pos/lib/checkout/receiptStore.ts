import type { ReceiptStore } from "@sammys/core";
import type { StoreRow } from "../useStore";

/** Maps the local `stores` row into the receipt's store block. Shared by every receipt/slip. */
export function buildReceiptStore(store: StoreRow | null): ReceiptStore {
  return {
    tradingName: store?.trading_name ?? "EBC HOLDINGS",
    addressLine1: store?.address_line1 ?? null,
    addressLine2: store?.address_line2 ?? null,
    city: store?.city ?? null,
    postalCode: store?.postal_code ?? null,
    phoneMobile: store?.phone_mobile ?? null,
    phoneLandline: store?.phone_landline ?? null,
    email: store?.email ?? null,
    website: store?.website ?? null,
    registrationNumber: store?.registration_number ?? null,
    vatNumber: store?.vat_number ?? null,
    isVatRegistered: store?.is_vat_registered === 1,
    logoDataUri: store?.logo_data_uri ?? null,
    receiptFooter: store?.receipt_footer ?? null,
  };
}
