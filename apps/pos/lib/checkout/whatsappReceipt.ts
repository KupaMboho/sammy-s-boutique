import { Linking } from "react-native";
import { type ReceiptData, toWhatsAppNumber, whatsAppReceiptText } from "@sammys/core";

/**
 * Opens WhatsApp with the receipt summary addressed to the customer.
 *
 * Uses the wa.me link rather than the whatsapp:// scheme: it resolves whether
 * or not WhatsApp is installed (falling back to the browser), so a missing app
 * doesn't strand the cashier with a dead button. Sending a receipt must never
 * be able to affect the sale — it's already committed (rule 10).
 */
export async function sendReceiptViaWhatsApp(data: ReceiptData, phone: string): Promise<void> {
  const number = toWhatsAppNumber(phone);
  if (!number) throw new Error("That customer has no usable phone number.");
  const url = `https://wa.me/${number}?text=${encodeURIComponent(whatsAppReceiptText(data))}`;
  await Linking.openURL(url);
}
