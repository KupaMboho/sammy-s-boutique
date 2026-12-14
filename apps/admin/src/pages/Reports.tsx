import {
  REPORT_SLOW_DAYS,
  SALE_LINE_COLUMNS,
  SALE_STATUS_LABELS,
  buildReport,
  calendarMonth,
  costNote,
  formatPeriod,
  harareDate,
  makePeriod,
  outstandingFromRows,
  reportHtml,
  reportInputFromRows,
  slowMovers,
  stockProductsFromRows,
  summaryRows,
  toCsv,
} from "@sammys/core";
import { useMemo, useState } from "react";
import { Button, Card, Empty, ErrorNote, Field, Loading, PageHeader, Table, TextInput, td, tdNum } from "../components/ui";
import { useBusinessRows, useTable } from "../lib/data";
import { download, showDateTime, todayInHarare, usd } from "../lib/format";
import { printHtml } from "../lib/print";
import type { Sale, SaleLine, Settings } from "../lib/rows";
import { isLive } from "../lib/rows";

export function Reports() {
  const month = calendarMonth(todayInHarare());
  const [from, setFrom] = useState(month.from);
  const [to, setTo] = useState(month.to);
  const { rows, isLoading, error } = useBusinessRows();
  const settings = useTable<Settings>("settings");
  const fullSales = useTable<Sale>("sales");
  const fullLines = useTable<SaleLine>("sale_lines");

  const periodResult = useMemo(() => {
    try {
      return { period: makePeriod(from, to), error: null };
    } catch (e) {
      return { period: null, error: e as Error };
    }
  }, [from, to]);
  const period = periodResult.period;

  const report = useMemo(
    () => (rows && period ? buildReport(reportInputFromRows(rows, period), period) : null),
    [rows, period],
  );
  const today = todayInHarare();
  const slow = useMemo(
    () => (rows ? slowMovers(stockProductsFromRows(rows), today, REPORT_SLOW_DAYS) : []),
    [rows, today],
  );
  const owed = useMemo(() => (rows ? outstandingFromRows(rows) : null), [rows]);

  function print() {
    if (!report || !owed || !period) return;
    printHtml(
      reportHtml(report, {
        businessName: settings.data?.find(isLive)?.business_name ?? "Sammy's Boutique",
        title: formatPeriod(period),
        generatedAt: showDateTime(new Date().toISOString()),
        slowMovers: slow,
        slowMoverDays: REPORT_SLOW_DAYS,
        outstanding: owed,
      }),
    );
  }

  function exportLines() {
    if (!period || !fullSales.data || !fullLines.data) return;
    const sales = new Map(
      fullSales.data
        .filter((s) => isLive(s) && harareDate(s.sold_at) >= period.from && harareDate(s.sold_at) <= period.to)
        .map((s) => [s.id, s]),
    );
    const out = fullLines.data
      .filter((l) => isLive(l) && sales.has(l.sale_id))
      .flatMap((l) => {
        const s = sales.get(l.sale_id);
        if (!s) return [];
        return [
          {
            receiptNo: s.receipt_no,
            soldAt: `${harareDate(s.sold_at)}`,
            status: SALE_STATUS_LABELS[s.status],
            product: l.product_name,
            qty: l.qty,
            unitPriceCents: l.unit_price_usd_cents,
            multibuyDiscountCents: l.multibuy_discount_cents,
            lineDiscountCents: l.line_discount_cents,
            lineTotalCents: l.line_total_cents,
            unitCostCents: l.unit_cost_usd_cents,
            costSource: l.cost_source,
          },
        ];
      })
      .sort((a, b) => (a.soldAt < b.soldAt ? -1 : a.soldAt > b.soldAt ? 1 : a.receiptNo.localeCompare(b.receiptNo)));
    download(`items-sold-${period.from}-to-${period.to}.csv`, toCsv(SALE_LINE_COLUMNS, out));
  }

  const note = report ? costNote(report) : null;
  return (
    <>
      <PageHeader
        title="Reports"
        subtitle={period ? formatPeriod(period) : undefined}
        actions={
          <>
            <Button kind="secondary" onClick={exportLines} disabled={!report || !fullLines.data}>
              Items sold CSV
            </Button>
            <Button onClick={print} disabled={!report}>
              Print or save PDF
            </Button>
          </>
        }
      />
      <div className="mb-6 flex flex-wrap items-end gap-3">
        <Field label="From">
          <TextInput type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="To">
          <TextInput type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
      </div>
      {periodResult.error && <ErrorNote error={periodResult.error} />}
      {error && <ErrorNote error={error} />}
      {isLoading && <Loading what="Working out the report" />}
      {report && (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Profit and loss">
              <dl className="divide-y divide-line text-sm">
                {summaryRows(report).map((r) => (
                  <div key={r.label} className="flex justify-between py-2">
                    <dt className={r.strong ? "font-semibold text-ink" : "text-muted"}>{r.label}</dt>
                    <dd className={`tabular-nums ${r.strong ? "font-semibold text-ink" : "text-ink"}`}>{r.value}</dd>
                  </div>
                ))}
              </dl>
              {note && <p className="mt-3 rounded-lg bg-warning-bg p-3 text-sm text-warning-fg">{note}</p>}
            </Card>
            <Card title="By category">
              {report.categories.length === 0 ? (
                <Empty>Nothing sold in this period.</Empty>
              ) : (
                <Table head={[{ label: "Category" }, { label: "Units", numeric: true }, { label: "Revenue", numeric: true }, { label: "Profit", numeric: true }]}>
                  {report.categories.map((c) => (
                    <tr key={c.categoryName}>
                      <td className={td}>{c.categoryName}</td>
                      <td className={tdNum}>{c.units}</td>
                      <td className={tdNum}>{usd(c.revenueCents)}</td>
                      <td className={tdNum}>{usd(c.profitCents)}</td>
                    </tr>
                  ))}
                </Table>
              )}
            </Card>
          </div>

          <Card title="Products">
            {report.products.length === 0 ? (
              <Empty>Nothing sold in this period.</Empty>
            ) : (
              <Table
                head={[
                  { label: "Product" },
                  { label: "Category" },
                  { label: "Units", numeric: true },
                  { label: "Revenue", numeric: true },
                  { label: "Cost", numeric: true },
                  { label: "Profit", numeric: true },
                ]}
              >
                {[...report.products]
                  .sort((a, b) => b.revenueCents - a.revenueCents)
                  .map((p) => (
                    <tr key={p.productId}>
                      <td className={td}>{p.name}</td>
                      <td className={td}>{p.categoryName}</td>
                      <td className={tdNum}>{p.units}</td>
                      <td className={tdNum}>{usd(p.revenueCents)}</td>
                      <td className={tdNum}>{usd(p.cogsCents)}</td>
                      <td className={tdNum}>{usd(p.profitCents)}</td>
                    </tr>
                  ))}
              </Table>
            )}
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Best customers">
              {report.topCustomers.length === 0 ? (
                <Empty>No named customers in this period.</Empty>
              ) : (
                <ol className="space-y-2 text-sm">
                  {report.topCustomers.map((c) => (
                    <li key={c.customerId} className="flex justify-between">
                      <span className="text-ink">{c.name}</span>
                      <span className="tabular-nums text-muted">
                        {c.salesCount} sales · {usd(c.revenueCents)}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </Card>
            <Card title={`Not sold in ${REPORT_SLOW_DAYS} days`}>
              {slow.length === 0 ? (
                <Empty>Everything in stock has sold recently.</Empty>
              ) : (
                <ul className="space-y-2 text-sm">
                  {slow.slice(0, 15).map((s) => (
                    <li key={s.productId} className="flex justify-between gap-2">
                      <span className="text-ink">{s.name}</span>
                      <span className="tabular-nums text-muted">
                        {s.onHand} in stock · {s.costKnown ? usd(s.valueCents) : "cost unknown"}
                        {s.daysSinceSold === null ? " · never sold" : ` · ${s.daysSinceSold} days`}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
