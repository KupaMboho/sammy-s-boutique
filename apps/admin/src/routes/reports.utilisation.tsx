import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { PageHeader } from "../components/PageHeader";
import { EmptyState } from "../components/EmptyState";
import { ReportTabs } from "../components/ReportTabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { downloadCsv } from "../lib/downloadCsv";
import { supabase } from "../lib/supabase";
import { useExplicitBranchId } from "../lib/useActiveStore";
import { sastDateOnly, startOfMonthSast, startOfWeekSast, startOfYearSast } from "../lib/sastDate";

export const Route = createFileRoute("/reports/utilisation")({
  component: UtilisationReportPage,
});

interface HireLineRow {
  variant_id: string;
  qty_out: number;
  hire_agreements: { hire_start: string } | null;
  product_variants: {
    size: string | null;
    type: string | null;
    academic_level: string | null;
    colour: string | null;
    fabric: string | null;
    products: { name: string } | null;
  } | null;
}

interface StockRow {
  id: string;
  hire_price_cents: number | null;
  stock_levels: { qty_on_hire: number }[];
}

function variantLabel(row: HireLineRow): string {
  const v = row.product_variants;
  const parts = [
    v?.products?.name,
    v?.size,
    v?.type,
    v?.academic_level,
    v?.colour,
    v?.fabric,
  ].filter(Boolean);
  return parts.join(" — ") || "Unnamed variant";
}

function UtilisationReportPage() {
  const today = sastDateOnly();
  const [fromDate, setFromDate] = useState(startOfMonthSast());
  const [toDate, setToDate] = useState(today);

  // Utilisation is hires-per-unit-owned, and both halves are per-branch: a
  // hire belongs to the shop that took it, and the units it is divided by are
  // that shop's stock. Unscoped, one branch's hires were divided by another's
  // stock — a ratio describing no real shop.
  const storeId = useExplicitBranchId();

  const hireLines = useQuery({
    queryKey: ["reports", "utilisation", "hire_lines", storeId],
    queryFn: async () => {
      let query = supabase
        .from("hire_lines")
        .select(
          "variant_id, qty_out, hire_agreements(hire_start), product_variants(size, type, academic_level, colour, fabric, products(name))",
        );
      if (storeId !== null) query = query.eq("store_id", storeId);
      const { data, error } = await query;
      if (error) throw error;
      return data as unknown as HireLineRow[];
    },
  });

  const stock = useQuery({
    queryKey: ["reports", "utilisation", "stock", storeId],
    queryFn: async () => {
      let query = supabase
        .from("product_variants")
        .select("id, hire_price_cents, stock_levels(qty_on_hire)")
        .eq("is_active", true);
      if (storeId !== null) query = query.eq("stock_levels.store_id", storeId);
      const { data, error } = await query;
      if (error) throw error;
      return (data as unknown as StockRow[]).filter((row) => row.hire_price_cents !== null);
    },
  });

  const rows = useMemo(() => {
    // Summed rather than `[0]`, which took an arbitrary branch's row.
    const onHireById = new Map(
      (stock.data ?? []).map((v) => [
        v.id,
        v.stock_levels.reduce((sum, level) => sum + level.qty_on_hire, 0),
      ]),
    );
    const groups = new Map<string, { label: string; timesHired: number; unitsHired: number }>();

    for (const line of hireLines.data ?? []) {
      const hireStart = line.hire_agreements?.hire_start;
      if (!hireStart || hireStart < fromDate || hireStart > toDate) continue;
      const existing = groups.get(line.variant_id) ?? {
        label: variantLabel(line),
        timesHired: 0,
        unitsHired: 0,
      };
      existing.timesHired += 1;
      existing.unitsHired += line.qty_out;
      groups.set(line.variant_id, existing);
    }

    return [...groups.entries()]
      .map(([variantId, value]) => ({
        variantId,
        ...value,
        currentlyOnHire: onHireById.get(variantId) ?? 0,
      }))
      .sort((a, b) => b.timesHired - a.timesHired);
  }, [hireLines.data, stock.data, fromDate, toDate]);

  function handleExportCsv() {
    const csvRows = rows.map((row) => ({
      Variant: row.label,
      "Times hired": row.timesHired,
      "Units hired": row.unitsHired,
      "Currently on hire": row.currentlyOnHire,
    }));
    downloadCsv(`hire-utilisation-${fromDate}-to-${toDate}.csv`, csvRows);
  }

  const loading = hireLines.isPending || stock.isPending;
  const anyError = hireLines.isError || stock.isError;

  return (
    <div>
      <ReportTabs active="utilisation" />
      <PageHeader
        title="Hire utilisation"
        description="How often each variant is hired — plan next season's stock from demand, not guesswork."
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

      {loading && <p className="text-sm text-muted-foreground">Loading...</p>}
      {anyError && (
        <p className="text-sm text-danger-fg">
          Could not load one or more figures. Check your connection and reload.
        </p>
      )}

      {!loading && !anyError && rows.length === 0 && (
        <EmptyState
          title="No hires in this range"
          description="Nothing is seeded here — try a wider date range."
        />
      )}

      {!loading && !anyError && rows.length > 0 && (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-md py-sm">Variant</th>
                <th className="px-md py-sm text-right">Times hired</th>
                <th className="px-md py-sm text-right">Units hired</th>
                <th className="px-md py-sm text-right">Currently on hire</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.variantId} className="border-t border-border">
                  <td className="px-md py-sm text-foreground">{row.label}</td>
                  <td className="px-md py-sm text-right tabular-nums font-medium text-foreground">
                    {row.timesHired}
                  </td>
                  <td className="px-md py-sm text-right tabular-nums text-muted-foreground">
                    {row.unitsHired}
                  </td>
                  <td className="px-md py-sm text-right tabular-nums text-muted-foreground">
                    {row.currentlyOnHire}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
