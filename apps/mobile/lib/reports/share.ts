import { File, Paths } from "expo-file-system";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";

/** UTF-8 byte-order mark: tells Excel the file is UTF-8. */
const BOM = String.fromCharCode(0xfeff);

async function assertSharing(): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error("Sharing isn't available on this device");
  }
}

/** Makes the report PDF on the device and opens the share sheet (WhatsApp, email…). */
export async function shareReportPdf(html: string, title: string): Promise<void> {
  const { uri } = await Print.printToFileAsync({ html });
  await assertSharing();
  await Sharing.shareAsync(uri, {
    mimeType: "application/pdf",
    UTI: "com.adobe.pdf",
    dialogTitle: title,
  });
}

/** "Sales, December 2026" → "sales-december-2026.csv" */
export function csvFileName(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${slug || "export"}.csv`;
}

/**
 * Writes the CSV to the app's cache folder (the system may clear it; the data
 * itself is always in the app) and opens the share sheet with the file.
 * A UTF-8 byte-order mark makes Excel read names with accents correctly.
 */
export async function shareCsvFile(csv: string, title: string): Promise<void> {
  await assertSharing();
  const file = new File(Paths.cache, csvFileName(title));
  if (file.exists) file.delete();
  file.create();
  file.write(BOM + csv);
  await Sharing.shareAsync(file.uri, {
    mimeType: "text/csv",
    UTI: "public.comma-separated-values-text",
    dialogTitle: title,
  });
}
