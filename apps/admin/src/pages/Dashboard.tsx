import {
  type PeriodKind,
  buildReport,
  can,
  formatPercentBp,
  isLowStock,
  lowStockLevel,
  outstandingFromRows,
  reportInputFromRows,
  stockByProduct,
  stockFor,
} from "@sammys/core";
import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { PaymentMixChart, TrendChart } from "../components/Charts";
import { PeriodPicker, usePeriod } from "../components/PeriodPicker";
import { Card, Empty, ErrorNote, Kpi, Loading, PageHeader } from "../components/ui";
import { useAuth } from "../lib/auth";
import { useBusinessRows, useTable } from "../lib/data";
import { usd } from "../lib/format";
import { type Product, type Settings, isLive, productName } from "../lib/rows";

export function Dashboard() {
  const { membership } = useAuth();
  const [kind, setKind] = useState<PeriodKind>("today");
  const period = usePeriod(kind);
  const { rows, isLoading, error } = useBusinessRows();
  const settings = useTable<Settings>("settings");
  const products = useTable<Product>("products");
  const showCosts = can(membership?.role, "view_costs");

  const report = useMemo(
    () => (rows ? buildReport(reportInputFromRows(rows, period), period) : null),
    [rows, period],
  );
  const owed = useMemo(() => (rows ? outstandingFromRows(rows) : null), [rows]);
  const lowStock = useMemo(() => {
    if (!rows || !products.data) return [];
    const stock = stockByProduct(rows.movements);
    const shopDefault = settings.data?.find(isLive)?.low_stock_default ?? 3;
    return products.data
      .filter((p) => isLive(p) && p.is_active === 1)
      .map((p) => ({ p, available: stockFor(stock, p.id).available }))
      .filter(({ p, available }) => isLowStock(available, lowStockLevel(p.reorder_level, shopDefault)))
      .sort((a, b) => a.available - b.available);
  }, [rows, products.data, settings.data]);

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle="Everything the phone and tablet have sent. Sales made offline show after they sync."
        actions={<PeriodPicker value={kind} onChange={setKind} />}
      />
      {error && <ErrorNote error={error} />}
      {isLoading && <Loading what="Loading the business" />}
      {report && owed && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label="Revenue" value={usd(report.revenueCents)} note={`${report.salesCount} sales`} />
            <Kpi label="Average sale" value={usd(report.averageSaleCents)} />
            {showCosts ? (
              <>
                <Kpi
                  label="Gross profit"
                  value={usd(report.grossProfitCents)}
                  note={report.marginBp === null ? undefined : `${formatPercentBp(report.marginBp)} margin`}
                />
                <Kpi
                  label="Net profit"
                  value={usd(report.netProfitCents)}
                  note={`after ${usd(report.expensesCents)} expenses and ${usd(report.stockLossCents)} losses`}
                />
              </>
            ) : (
              <Kpi label="Refunds" value={usd(report.refundsCents)} />
            )}
            <Kpi label="Owed on credit" value={usd(owed.creditCents)} />
            <Kpi label="Owed on lay-bys" value={usd(owed.laybyCents)} />
          </div>
          {showCosts && report.estimatedCostUnits + report.unknownCostUnits > 0 && (
            <p className="rounded-lg bg-warning-bg p-3 text-sm text-warning-fg">
              Profit is an estimate: {report.estimatedCostUnits} units used the supplier list cost and{" "}
              {report.unknownCostUnits} had no cost yet.
            </p>
          )}

          <Card title="Sales per day">
            {report.salesCount === 0 ? (
              <Empty>No sales in this period yet.</Empty>
            ) : (
              <TrendChart daily={report.daily} showProfit={showCosts} />
            )}
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Best sellers">
              {report.bestByUnits.length === 0 ? (
                <Empty>Nothing sold yet.</Empty>
              ) : (
                <ol className="space-y-2 text-sm">
                  {report.bestByUnits.map((p) => (
                    <li key={p.productId} className="flex justify-between gap-2">
                      <span className="text-ink">{p.name}</span>
                      <span className="tabular-nums text-muted">
                        {p.units} sold · {usd(p.revenueCents)}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </Card>
            <Card title="How customers paid">
              {report.paymentMix.every((m) => m.amountCents <= 0) ? (
                <Empty>No payments in this period.</Empty>
              ) : (
                <PaymentMixChart mix={report.paymentMix} />
              )}
            </Card>
          </div>

          <Card
            title="Running low"
            action={
              <Link to="/stock" className="text-sm font-semibold text-primary">
                All stock
              </Link>
            }
          >
            {lowStock.length === 0 ? (
              <Empty>Nothing is below its reorder level.</Empty>
            ) : (
              <ul className="divide-y divide-line text-sm">
                {lowStock.slice(0, 10).map(({ p, available }) => (
                  <li key={p.id} className="flex justify-between py-2">
                    <span className="text-ink">{productName(p)}</span>
                    <span className="tabular-nums text-muted">{available} left</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
