import {
  type Period,
  addDays,
  calendarMonth,
  formatMonth,
  formatPeriod,
  reportText,
} from "@sammys/core";
import { Stack } from "expo-router";
import { useState } from "react";
import { StyleSheet } from "react-native";
import { space } from "@sammys/ui";
import { Banner } from "../components/ui/Banner";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Screen } from "../components/ui/Screen";
import { Segmented } from "../components/ui/Segmented";
import { Text } from "../components/ui/Text";
import { useApp } from "../lib/AppProvider";
import {
  EXPORT_DATASETS,
  EXPORT_LABELS,
  type ExportDataset,
  exportCsv,
  monthlyReportHtml,
} from "../lib/reports/exports";
import { loadReport } from "../lib/reports/loadReport";
import { shareCsvText, shareReportPdf } from "../lib/reports/share";
import { sendWhatsAppText } from "../lib/receipts/share";
import { loadBusiness } from "../lib/sales/loadSale";
import { todayInHarare } from "../lib/settings/fx";

type Which = "this" | "last";

function monthFor(which: Which, today: string): Period {
  const thisMonth = calendarMonth(today);
  return which === "this" ? thisMonth : calendarMonth(addDays(thisMonth.from, -1));
}

/** The monthly PDF report, a WhatsApp summary, and CSV exports. */
export default function ReportsScreen() {
  const { repo } = useApp();
  const [which, setWhich] = useState<Which>("this");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "info" | "danger"; text: string } | null>(null);
  const today = todayInHarare();
  const month = monthFor(which, today);
  const title = formatMonth(month.from);

  const run = async (label: string, work: () => Promise<void>) => {
    setBusy(label);
    setMessage(null);
    try {
      await work();
    } catch (e) {
      setMessage({ tone: "danger", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
    }
  };

  const sharePdf = () =>
    run("pdf", async () => {
      const { html } = await monthlyReportHtml(repo, month.from, today, new Date().toISOString());
      await shareReportPdf(html, `${title} report`);
    });

  const sendSummary = () =>
    run("text", async () => {
      const [report, business] = await Promise.all([loadReport(repo, month), loadBusiness(repo)]);
      await sendWhatsAppText(reportText(report, { businessName: business.name, title }), null);
    });

  const shareCsv = (dataset: ExportDataset) =>
    run(dataset, async () => {
      const csv = await exportCsv(repo, dataset, month);
      await shareCsvText(csv, `${EXPORT_LABELS[dataset]}, ${title}`);
    });

  return (
    <Screen>
      <Stack.Screen options={{ headerShown: true, title: "Reports & export" }} />
      <Segmented
        label="Month"
        options={[
          { value: "this", label: "This month" },
          { value: "last", label: "Last month" },
        ]}
        value={which}
        onChange={setWhich}
      />
      <Text tone="secondary">
        {title} · {formatPeriod(month)}
      </Text>
      {message ? <Banner tone={message.tone} title={message.text} /> : null}

      <Text variant="label" tone="secondary" accessibilityRole="header">
        MONTHLY REPORT
      </Text>
      <Card style={styles.group}>
        <Button
          label={busy === "pdf" ? "Making PDF…" : "Share report PDF"}
          disabled={busy !== null}
          onPress={sharePdf}
        />
        <Button
          label="Send summary on WhatsApp"
          variant="secondary"
          disabled={busy !== null}
          onPress={sendSummary}
        />
      </Card>

      <Text variant="label" tone="secondary" accessibilityRole="header">
        EXPORT (CSV)
      </Text>
      <Card style={styles.group}>
        <Text variant="caption" tone="secondary">
          Sent as text: paste it into Google Sheets or Excel and it splits into columns. Stock is as
          of today; everything else covers {title}.
        </Text>
        {EXPORT_DATASETS.map((d) => (
          <Button
            key={d}
            label={EXPORT_LABELS[d]}
            variant="secondary"
            disabled={busy !== null}
            onPress={() => shareCsv(d)}
          />
        ))}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  group: { gap: space.sm },
});
