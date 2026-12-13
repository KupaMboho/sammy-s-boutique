import { formatZar } from "./money";
import type { ReceiptData } from "./receipt";

/**
 * Normalises a locally-entered ZA number into the international form WhatsApp
 * expects (no plus, no spaces): "082 123 4567" -> "27821234567".
 *
 * Kept deliberately narrow — it only handles the local 0-prefixed and already-
 * international forms rather than trying to parse arbitrary input, because
 * silently "correcting" a number into someone else's is worse than not sending.
 */
export function toWhatsAppNumber(phone: string, countryCode = "27"): string | null {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 0) return null;
  if (digits.startsWith("00")) return digits.slice(2);
  if (digits.startsWith(countryCode) && digits.length > countryCode.length + 6) return digits;
  if (digits.startsWith("0")) return countryCode + digits.slice(1);
  return digits;
}

/** A short plain-text summary — the PDF itself still goes via the share sheet. */
export function whatsAppReceiptText(data: ReceiptData): string {
  const lines = data.lines
    .map((line) => `${line.qty} x ${line.description} — ${formatZar(line.lineTotalCents)}`)
    .join("\n");
  const due = data.hire?.dueDate
    ? `\nReturn by: ${data.hire.dueDate.toLocaleDateString("en-ZA", { timeZone: "Africa/Johannesburg" })}`
    : "";
  const deposit = data.hire?.depositTotalCents
    ? `\nRefundable deposit: ${formatZar(data.hire.depositTotalCents)}`
    : "";
  return [
    `${data.store.tradingName} — receipt ${data.deviceReference}`,
    "",
    lines,
    "",
    `Total: ${formatZar(data.totalCents)}${deposit}${due}`,
  ].join("\n");
}
