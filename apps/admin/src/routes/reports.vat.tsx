import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { formatZar } from "@sammys/core";
import { PageHeader } from "../components/PageHeader";
import { EmptyState } from "../components/EmptyState";
import { ReportTabs } from "../components/ReportTabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { useExplicitBranchId } from "../lib/useActiveStore";
import { downloadCsv } from "../lib/downloadCsv";
import { supabase } from "../lib/supabase";
import {
  sastDateOnly,
  sastRangeBounds,
  startOfMonthSast,
  startOfWeekSast,
  startOfYearSast,
} from "../lib/sastDate";

export const Route = createFileRoute("/reports/vat")({
  component: VatReportPage,
});

type TaxClass = "standard" | "zero_rated" | "exempt";

const TAX_CLASS_LABEL: Record<TaxClass, string> = {
  standard: "Standard",
  zero_rated: "Zero-rated",
  exempt: "Exempt",
};

const REVENUE_LINE_TYPES = new Set(["sale", "hire", "fee"]);

interface StoreRow {
  is_vat_registered: boolean;
  vat_number: string | null;
  vat_rate_bp: number;
}

interface RevenueLineRow {
  line_type: string;
  tax_class: TaxClass;
  line_total_cents: number | null;
  tax_cents: number | null;
}

interface TransactionWithLinesRow {
  id: string;
  transaction_lines: RevenueLineRow[];
}

function VatReportPage() {
  const today = sastDateOnly();
  const [fromDate, setFromDate] = useState(startOfMonthSast());
  const [toDate, setToDate] = useState(today);
  const { startIso, endIso } = sastRangeBounds(fromDate, toDate);

  const storeId = useExplicitBranchId();
  const store = useQuery({
    queryKey: ["reports", "vat", "store", storeId],
    queryFn: async () => {
      // `.single()` errors when more than one row matches, and every branch is
      // visible now — so this threw rather than reporting. VAT registration is
      // a property of a branch, so it is read for the branch being viewed.
      const { data, error } = await supabase
        .from("stores")
        .select("is_vat_registered, vat_number, vat_rate_bp")
        .eq("id", storeId ?? "")
        .single();
      if (error) throw error;
      return data as StoreRow;
    },
  });

  const revenue = useQuery({
    queryKey: ["reports", "vat", "revenue", startIso, endIso, storeId],
    queryFn: async () => {
      // Scoped to the branch whose VAT settings this page is already showing
      // above. Unfiltered, one shop's registration status was reported over
      // every shop's turnover.
      const { data, error } = await supabase
        .from("transactions")
        .select("id, transaction_lines(line_type, tax_class, line_total_cents, tax_cents)")
        .eq("store_id", storeId ?? "")
        .gte("occurred_at", startIso)
        .lt("occurred_at", endIso);
      if (error) throw error;
      return data as unknown as TransactionWithLinesRow[];
    },
  });

  const byClass = useMemo(() => {
    const totals: Record<TaxClass, { grossCents: number; vatCents: number }> = {
      standard: { grossCents: 0, vatCents: 0 },
      zero_rated: { grossCents: 0, vatCents: 0 },
      exempt: { grossCents: 0, vatCents: 0 },
    };
    for (const txn of revenue.data ?? []) {
      for (const line of txn.transaction_lines) {
        if (!REVENUE_LINE_TYPES.has(line.line_type)) continue;
        totals[line.tax_class].grossCents += line.line_total_cents ?? 0;
        totals[line.tax_class].vatCents += line.tax_cents ?? 0;
      }
    }
    return totals;
  }, [revenue.data]);

  const totalGrossCents =
    byClass.standard.grossCents + byClass.zero_rated.grossCents + byClass.exempt.grossCents;
  const totalVatCents =
    byClass.standard.vatCents + byClass.zero_rated.vatCents + byClass.exempt.vatCents;

  function handleExportCsv() {
    const csvRows = (Object.keys(TAX_CLASS_LABEL) as TaxClass[]).map((taxClass) => ({
      "Tax class": TAX_CLASS_LABEL[taxClass],
      "Net sales (R)": ((byClass[taxClass].grossCents - byClass[taxClass].vatCents) / 100).toFixed(
        2,
      ),
      "VAT (R)": (byClass[taxClass].vatCents / 100).toFixed(2),
      "Gross (R)": (byClass[taxClass].grossCents / 100).toFixed(2),
    }));
    downloadCsv(`vat-report-${fromDate}-to-${toDate}.csv`, csvRows);
  }

  const loading = store.isPending || revenue.isPending;
  const anyError = store.isError || revenue.isError;

  // No single branch can answer this, so say so rather than showing one shop's
  // figures under a heading that reads "All branches". VAT registration, and
  // its number, belong to a branch.
  if (storeId === null) {
    return (
      <div>
        <ReportTabs active="vat" />
        <PageHeader title="VAT report" />
        <EmptyState
          title="Choose a branch"
          description="VAT registration is set per branch, so this report needs one. Pick a branch in the top bar."
        />
      </div>
    );
  }

  return (
    <div>
      <ReportTabs active="vat" />
      <PageHeader
        title="VAT report"
        description="Output VAT on sale, hire and fee revenue for the selected period — no supplier/input-VAT side is tracked in this schema."
        actions={
          <div className="no-print flex gap-sm">
            <Button variant="outline" onClick={handleExportCsv}>
              Export CSV
            </Button>
            <Button variant="outline" onClick={() => window.print()}>
              Print / Save as PDF
            </Button>
          </div>
        }
      />

      {loading && <p className="text-sm text-muted-foreground">Loading...</p>}
      {anyError && (
        <p className="text-sm text-danger-fg">
          Could not load one or more figures. Check your connection and reload.
        </p>
      )}

      {!loading && !anyError && store.data && !store.data.is_vat_registered && (
        <p className="mb-lg rounded-md bg-info-bg px-md py-sm text-sm text-info-fg">
          Not VAT registered — figures below will be zero until VAT is enabled in Settings. This
          report stays ready for when that changes; it isn't hardcoded to zero (CLAUDE.md rule 2).
        </p>
      )}

      {!loading && !anyError && store.data?.is_vat_registered && (
        <p className="mb-lg text-sm text-muted-foreground">
          VAT number {store.data.vat_number ?? "—"} · rate{" "}
          {(store.data.vat_rate_bp / 100).toFixed(2)}%
        </p>
      )}

      {!loading && !anyError && (
        <>
          <Card className="no-print mb-lg flex flex-wrap items-end gap-md p-md">
            <div className="flex gap-xs">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setFromDate(today);
                  setToDate(today);
                }}
              >
                Today
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setFromDate(startOfWeekSast());
                  setToDate(today);
                }}
              >
                This week
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setFromDate(startOfMonthSast());
                  setToDate(today);
                }}
              >
                This month
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setFromDate(startOfYearSast());
                  setToDate(today);
                }}
              >
                This year
              </Button>
            </div>
            <div>
              <label
                className="block text-xs font-medium uppercase text-muted-foreground"
                htmlFor="fromDate"
              >
                From
              </label>
              <Input
                id="fromDate"
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="mt-xs"
              />
            </div>
            <div>
              <label
                className="block text-xs font-medium uppercase text-muted-foreground"
                htmlFor="toDate"
              >
                To
              </label>
              <Input
                id="toDate"
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="mt-xs"
              />
            </div>
          </Card>

          <Card className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-md py-sm">Tax class</th>
                  <th className="px-md py-sm text-right">Net sales</th>
                  <th className="px-md py-sm text-right">VAT</th>
                  <th className="px-md py-sm text-right">Gross</th>
                </tr>
              </thead>
              <tbody>
                {(Object.keys(TAX_CLASS_LABEL) as TaxClass[]).map((taxClass) => (
                  <tr key={taxClass} className="border-t border-border">
                    <td className="px-md py-sm text-foreground">{TAX_CLASS_LABEL[taxClass]}</td>
                    <td className="px-md py-sm text-right tabular-nums text-muted-foreground">
                      {formatZar(byClass[taxClass].grossCents - byClass[taxClass].vatCents)}
                    </td>
                    <td className="px-md py-sm text-right tabular-nums text-muted-foreground">
                      {formatZar(byClass[taxClass].vatCents)}
                    </td>
                    <td className="px-md py-sm text-right tabular-nums font-medium text-foreground">
                      {formatZar(byClass[taxClass].grossCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-border bg-muted">
                  <td className="px-md py-sm font-semibold text-foreground">Total</td>
                  <td className="px-md py-sm text-right tabular-nums text-muted-foreground">
                    {formatZar(totalGrossCents - totalVatCents)}
                  </td>
                  <td className="px-md py-sm text-right tabular-nums text-muted-foreground">
                    {formatZar(totalVatCents)}
                  </td>
                  <td className="px-md py-sm text-right tabular-nums font-semibold text-foreground">
                    {formatZar(totalGrossCents)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </Card>
        </>
      )}
    </div>
  );
}
