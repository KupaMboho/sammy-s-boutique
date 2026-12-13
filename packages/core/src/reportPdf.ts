/**
 * The monthly report: an HTML page for expo-print to turn into a PDF Sammy can
 * share on WhatsApp, plus a short text summary for a message.
 *
 * Colours are copies of @sammys/ui tokens (plum 500, neutral 900/600/200), as in
 * receipt.ts. Every product, category and customer name is escaped.
 */

import { escapeHtml } from "./html";
import { type Cents, formatUsd } from "./money";
import { PAYMENT_METHOD_LABELS } from "./payments";
import { formatPeriod } from "./period";
import { type Report, type SlowMover, formatPercentBp } from "./reports";

export interface ReportMeta {
  readonly businessName: string;
  /** "December 2026" or a period label. */
  readonly title: string;
  /** When the report was made, already formatted for display. */
  readonly generatedAt: string;
  readonly slowMovers: readonly SlowMover[];
  readonly slowMoverDays: number;
  readonly outstanding: { readonly creditCents: Cents; readonly laybyCents: Cents };
}

interface Row {
  readonly label: string;
  readonly value: string;
  readonly strong?: boolean;
}

export function summaryRows(r: Report): Row[] {
  const kept: Row[] =
    r.keptDepositsCents > 0
      ? [{ label: "Lay-by deposits kept", value: formatUsd(r.keptDepositsCents) }]
      : [];
  return [
    { label: "Sales", value: String(r.salesCount) },
    { label: "Sales total", value: formatUsd(r.salesTotalCents) },
    { label: "Refunds", value: `−${formatUsd(r.refundsCents)}` },
    ...kept,
    { label: "Revenue", value: formatUsd(r.revenueCents), strong: true },
    { label: "Average sale", value: formatUsd(r.averageSaleCents) },
    { label: "Cost of goods sold", value: `−${formatUsd(r.cogsCents)}` },
    { label: "Gross profit", value: formatUsd(r.grossProfitCents), strong: true },
    { label: "Margin", value: r.marginBp === null ? "—" : formatPercentBp(r.marginBp) },
    { label: "Expenses", value: `−${formatUsd(r.expensesCents)}` },
    { label: "Stock written off", value: `−${formatUsd(r.stockLossCents)}` },
    { label: "Net profit", value: formatUsd(r.netProfitCents), strong: true },
  ];
}

/** Explains estimated or unknown costs, or null when every cost is from real stock. */
export function costNote(r: Report): string | null {
  const parts: string[] = [];
  if (r.estimatedCostUnits > 0) {
    parts.push(
      `${r.estimatedCostUnits} item${r.estimatedCostUnits === 1 ? "" : "s"} used the supplier list price as cost (${formatUsd(r.estimatedCogsCents)})`,
    );
  }
  if (r.unknownCostUnits > 0) {
    parts.push(
      `${r.unknownCostUnits} item${r.unknownCostUnits === 1 ? "" : "s"} had no known cost, so profit on them is overstated`,
    );
  }
  return parts.length === 0 ? null : `${parts.join("; ")}.`;
}

export function reportText(r: Report, meta: Pick<ReportMeta, "businessName" | "title">): string {
  const lines = [`*${meta.businessName}: ${meta.title}*`, formatPeriod(r.period), ""];
  for (const row of summaryRows(r)) {
    lines.push(row.strong ? `*${row.label}: ${row.value}*` : `${row.label}: ${row.value}`);
  }
  if (r.bestByProfit.length > 0) {
    lines.push("", "Most profit:");
    for (const p of r.bestByProfit) lines.push(`• ${p.name}: ${formatUsd(p.profitCents)}`);
  }
  const note = costNote(r);
  if (note) lines.push("", note);
  return lines.join("\n");
}

export function reportHtml(r: Report, meta: ReportMeta): string {
  const e = escapeHtml;
  const rows = (items: readonly (readonly string[])[], numeric: readonly boolean[]) =>
    items
      .map(
        (cells) =>
          `<tr>${cells.map((c, i) => `<td class="${numeric[i] ? "amt" : ""}">${e(c)}</td>`).join("")}</tr>`,
      )
      .join("");
  const table = (
    title: string,
    head: readonly string[],
    numeric: readonly boolean[],
    items: readonly (readonly string[])[],
  ) =>
    items.length === 0
      ? ""
      : `<h2>${e(title)}</h2><table class="grid"><tr>${head
          .map((h, i) => `<th class="${numeric[i] ? "amt" : ""}">${e(h)}</th>`)
          .join("")}</tr>${rows(items, numeric)}</table>`;

  const summary = summaryRows(r)
    .map(
      (row) =>
        `<tr class="${row.strong ? "strong" : ""}"><td>${e(row.label)}</td><td class="amt">${e(row.value)}</td></tr>`,
    )
    .join("");
  const note = costNote(r);
  const owed = meta.outstanding.creditCents + meta.outstanding.laybyCents;

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  body { font-family: -apple-system, Roboto, "Segoe UI", sans-serif; color: #141414; margin: 0; padding: 28px; font-size: 13px; }
  h1 { font-size: 22px; margin: 0; color: #5B2A86; }
  h2 { font-size: 15px; margin: 20px 0 6px; color: #5B2A86; }
  .muted { color: #5A4D54; margin: 2px 0; }
  table { width: 100%; border-collapse: collapse; }
  td, th { padding: 3px 4px; vertical-align: top; text-align: left; }
  th { border-bottom: 1px solid #E4DADF; color: #5A4D54; font-weight: 600; }
  .grid tr td { border-bottom: 1px solid #E4DADF; }
  .amt { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .summary { max-width: 360px; }
  .strong td { font-weight: 700; font-size: 15px; }
  .note { margin-top: 10px; padding: 6px 10px; border: 1px solid #E4DADF; color: #5A4D54; }
</style></head>
<body>
  <h1>${e(meta.businessName)}</h1>
  <p class="muted">${e(meta.title)} · ${e(formatPeriod(r.period))}</p>
  <p class="muted">Made ${e(meta.generatedAt)}</p>
  <h2>Summary</h2>
  <table class="summary">${summary}</table>
  ${note ? `<div class="note">${e(note)}</div>` : ""}
  ${table(
    "Profit by category",
    ["Category", "Units", "Revenue", "Profit"],
    [false, true, true, true],
    r.categories.map((c) => [
      c.categoryName,
      String(c.units),
      formatUsd(c.revenueCents),
      formatUsd(c.profitCents),
    ]),
  )}
  ${table(
    "Profit by product",
    ["Product", "Units", "Revenue", "Cost", "Profit"],
    [false, true, true, true, true],
    r.products.map((p) => [
      p.name,
      String(p.units),
      formatUsd(p.revenueCents),
      formatUsd(p.cogsCents),
      formatUsd(p.profitCents),
    ]),
  )}
  ${table(
    "How customers paid",
    ["Method", "Amount"],
    [false, true],
    r.paymentMix.map((m) => [PAYMENT_METHOD_LABELS[m.method], formatUsd(m.amountCents)]),
  )}
  ${table(
    "Top customers",
    ["Customer", "Sales", "Spent"],
    [false, true, true],
    r.topCustomers.map((c) => [c.name, String(c.salesCount), formatUsd(c.revenueCents)]),
  )}
  ${table(
    `Not sold in ${meta.slowMoverDays} days`,
    ["Product", "On hand", "Value at cost"],
    [false, true, true],
    meta.slowMovers.map((s) => [
      s.name,
      String(s.onHand),
      s.costKnown ? formatUsd(s.valueCents) : "cost unknown",
    ]),
  )}
  ${
    owed > 0
      ? `<h2>Still owed to you</h2><table class="summary">
    <tr><td>Credit sales</td><td class="amt">${e(formatUsd(meta.outstanding.creditCents))}</td></tr>
    <tr><td>Lay-bys</td><td class="amt">${e(formatUsd(meta.outstanding.laybyCents))}</td></tr></table>`
      : ""
  }
</body></html>`;
}
