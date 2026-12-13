import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { Share } from "react-native";

/** Makes the report PDF on the device and opens the share sheet (WhatsApp, email…). */
export async function shareReportPdf(html: string, title: string): Promise<void> {
  const { uri } = await Print.printToFileAsync({ html });
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error("Sharing isn't available on this device");
  }
  await Sharing.shareAsync(uri, {
    mimeType: "application/pdf",
    UTI: "com.adobe.pdf",
    dialogTitle: title,
  });
}

/**
 * Shares CSV as text through the share sheet. Saving a real .csv file needs
 * expo-file-system, which is not in the approved stack yet (OQ13); pasted into
 * Google Sheets or Excel, the text splits into columns.
 */
export async function shareCsvText(csv: string, title: string): Promise<void> {
  await Share.share({ message: csv, title });
}
