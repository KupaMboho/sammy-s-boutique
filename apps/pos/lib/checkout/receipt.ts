import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { type ReceiptData, renderReceiptHtml } from "@sammys/core";

/**
 * v1 has no thermal printer (DECISIONS.md ADR-009). "Print" opens Android's native
 * print framework — any driverless/Wi-Fi printer, no ESC/POS byte-wrangling.
 */
export async function printReceipt(data: ReceiptData): Promise<void> {
  const html = renderReceiptHtml(data);
  await Print.printAsync({ html });
}

/**
 * "Share" opens the standard OS share sheet — the cashier picks WhatsApp, Gmail,
 * anything installed. No server-side email sending is built (that's a real
 * separate infra decision — OQ25 — not assumed here).
 */
export async function shareReceipt(data: ReceiptData): Promise<void> {
  const html = renderReceiptHtml(data);
  const { uri } = await Print.printToFileAsync({ html });
  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    throw new Error("Sharing is not available on this device");
  }
  await Sharing.shareAsync(uri, { mimeType: "application/pdf", dialogTitle: "Share receipt" });
}
