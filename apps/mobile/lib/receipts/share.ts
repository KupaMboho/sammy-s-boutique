import { type ReceiptData, receiptHtml, receiptText, whatsAppUrl } from "@sammys/core";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { Linking, Share } from "react-native";

/**
 * Builds the PDF on the device (offline) and opens the share sheet, where Sammy
 * picks WhatsApp and the chat. The PDF is made fresh each time from the stored
 * sale, so a reprint after a refund shows the refund.
 */
export async function shareReceiptPdf(data: ReceiptData): Promise<void> {
  const { uri } = await Print.printToFileAsync({ html: receiptHtml(data), width: 420 });
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error("Sharing isn't available on this device");
  }
  await Sharing.shareAsync(uri, {
    mimeType: "application/pdf",
    UTI: "com.adobe.pdf",
    dialogTitle: `Receipt ${data.receiptNo}`,
  });
}

/**
 * Opens WhatsApp with the text receipt, straight to the customer's chat when we
 * have their number. If WhatsApp isn't installed, falls back to the share sheet.
 */
export function sendReceiptText(data: ReceiptData, phone: string | null): Promise<void> {
  return sendWhatsAppText(receiptText(data), phone);
}

/** Any text to WhatsApp (to a number if given), falling back to the share sheet. */
export async function sendWhatsAppText(text: string, phone: string | null): Promise<void> {
  try {
    await Linking.openURL(whatsAppUrl(text, phone));
  } catch {
    await Share.share({ message: text });
  }
}
