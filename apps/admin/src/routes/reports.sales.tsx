import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { formatZar } from "@sammys/core";
import { PageHeader } from "../components/PageHeader";
import { EmptyState } from "../components/EmptyState";
import { ListLimitNotice } from "../components/ListLimitNotice";
import { ReportTabs } from "../components/ReportTabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { errorMessage } from "../lib/errorMessage";
import { fetchPaged } from "../lib/paged";
import { downloadCsv } from "../lib/downloadCsv";
import { supabase } from "../lib/supabase";
import { useExplicitBranchId } from "../lib/useActiveStore";
import {
  sastDateOnly,
  sastRangeBounds,
  startOfMonthSast,
  startOfWeekSast,
  startOfYearSast,
} from "../lib/sastDate";

export const Route = createFileRoute("/reports/sales")({
  component: SalesReportPage,
});

type GroupBy = "day" | "week" | "month" | "product" | "category" | "staff";

const GROUP_OPTIONS: { value: GroupBy; label: string }[] = [
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "product", label: "Product" },
  { value: "category", label: "Category" },
  { value: "staff", label: "Staff" },
];

const REVENUE_LINE_TYPES = new Set(["sale", "hire", "fee"]);

interface RevenueLineRow {
  line_type: string;
  line_total_cents: number | null;
  product_variants: {
    size: string | null;
    products: { name: string; categories: { name: string } | null } | null;
  } | null;
}

interface TransactionWithLinesRow {
  id: string;
  occurred_at: string;
  staff: { full_name: string } | null;
  transaction_lines: RevenueLineRow[];
}

interface FlatRevenueLine {
  readonly occurredAt: string;
  readonly staffName: string;
  readonly productName: string;
  readonly categoryName: string;
  readonly amountCents: number;
}

function flatten(rows: readonly TransactionWithLinesRow[]): readonly FlatRevenueLine[] {
  const flat: FlatRevenueLine[] = [];
  for (const row of rows) {
    for (const line of row.transaction_lines) {
      if (!REVENUE_LINE_TYPES.has(line.line_type)) continue;
      flat.push({
        occurredAt: row.occurred_at,
        staffName: row.staff?.full_name ?? "Unknown",
        productName: line.product_variants?.products?.name ?? "Fee",
        categoryName: line.product_variants?.products?.categories?.name ?? "Uncategorised",
        amountCents: line.line_total_cents ?? 0,
      });
    }
  }
  return flat;
}

function groupKey(line: FlatRevenueLine, groupBy: GroupBy): string {
  const occurred = new Date(line.occurredAt);
  switch (groupBy) {
    case "day":
      return sastDateOnly(occurred);
    case "week":
      return startOfWeekSast(occurred);
    case "month":
      return startOfMonthSast(occurred);
    case "product":
      return line.productName;
    case "category":
      return line.categoryName;
    case "staff":
      return line.staffName;
  }
}

function groupRevenue(
  lines: readonly FlatRevenueLine[],
  groupBy: GroupBy,
): readonly { label: string; totalCents: number; count: number }[] {
  const groups = new Map<string, { totalCents: number; count: number }>();
  for (const line of lines) {
    const key = groupKey(line, groupBy);
    const existing = groups.get(key) ?? { totalCents: 0, count: 0 };
    groups.set(key, {
      totalCents: existing.totalCents + line.amountCents,
      count: existing.count + 1,
    });
  }
  return [...groups.entries()]
    .map(([label, value]) => ({ label, ...value }))
    .sort((a, b) =>
      groupBy === "day" || groupBy === "week" || groupBy === "month"
        ? a.label.localeCompare(b.label)
        : b.totalCents - a.totalCents,
    );
}

const TENDER_LABEL: Record<string, string> = {
  cash: "Cash",
  card: "Card",
  eft: "EFT",
  deposit_applied: "Deposit applied",
};

function SalesReportPage() {
  // Revenue and tender mix both belong to a shop. Unscoped, an owner with a
  // branch selected read group takings as that branch's. `null` is the
  // owner's "All branches", where the group figure is the one meant.
  const storeId = useExplicitBranchId();
  const today = sastDateOnly();
  const [fromDate, setFromDate] = useState(startOfMonthSast());
  const [toDate, setToDate] = useState(today);
  const [groupBy, setGroupBy] = useState<GroupBy>("day");

  const { startIso, endIso } = sastRangeBounds(fromDate, toDate);

  const revenue = useQuery({
    queryKey: ["reports", "sales", "revenue", startIso, endIso, storeId],
    queryFn: async () => {
      let query = supabase
        .from("transactions")
        // `staff!staff_id` names the FK explicitly: transactions reference staff
        // twice (staff_id, approved_by_staff_id), and a bare `staff(...)` embed
        // is ambiguous — PostgREST rejects the whole query with PGRST201 rather
        // than picking one. "Sales by staff" means whoever rang the sale.
        .select(
          "id, occurred_at, staff!staff_id(full_name), transaction_lines(line_type, line_total_cents, product_variants(size, products(name, categories(name))))",
          // The heaviest read in the portal: a graduation-season month is a lot
          // of transactions, each dragging its lines. Truncated silently, the
          // revenue total below would simply have been wrong.
          { count: "exact" },
        )
        .gte("occurred_at", startIso)
        .lt("occurred_at", endIso);
      if (storeId !== null) query = query.eq("store_id", storeId);
      return fetchPaged<TransactionWithLinesRow>(query);
    },
  });

  const tender = useQuery({
    queryKey: ["reports", "sales", "tender", startIso, endIso, storeId],
    queryFn: async () => {
      let query = supabase
        .from("payments")
        .select("method, direction, amount_cents")
        .gte("occurred_at", startIso)
        .lt("occurred_at", endIso);
      if (storeId !== null) query = query.eq("store_id", storeId);
      const { data, error } = await query;
      if (error) throw error;
      return data as { method: string; direction: "in" | "out"; amount_cents: number }[];
    },
  });

  const flatLines = useMemo(() => flatten(revenue.data?.rows ?? []), [revenue.data]);
  const grouped = useMemo(() => groupRevenue(flatLines, groupBy), [flatLines, groupBy]);
  const totalCents = flatLines.reduce((sum, l) => sum + l.amountCents, 0);

  const tenderMix = useMemo(() => {
    const groups = new Map<string, number>();
    for (const p of tender.data ?? []) {
      const signed = p.direction === "in" ? p.amount_cents : -p.amount_cents;
      groups.set(p.method, (groups.get(p.method) ?? 0) + signed);
    }
    return [...groups.entries()];
  }, [tender.data]);

  function handleExportRevenueCsv() {
    const groupLabel = GROUP_OPTIONS.find((o) => o.value === groupBy)?.label ?? "Group";
    const csvRows = grouped.map((g) => ({
      [groupLabel]: g.label,
      Lines: g.count,
      "Revenue (R)": (g.totalCents / 100).toFixed(2),
    }));
    downloadCsv(`sales-by-${groupBy}-${fromDate}-to-${toDate}.csv`, csvRows);
  }

  return (
    <div>
      <ReportTabs active="sales" />
      <PageHeader
        title="Sales report"
        description="Revenue from sale, hire and fee lines — deposits are a liability, never counted here."
        actions={
          <div className="no-print flex gap-sm">
            <Button variant="outline" onClick={handleExportRevenueCsv}>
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

        <div>
          <label
            className="block text-xs font-medium uppercase text-muted-foreground"
            htmlFor="groupBy"
          >
            Group by
          </label>
          <Select value={groupBy} onValueChange={(value) => setGroupBy(value as GroupBy)}>
            <SelectTrigger id="groupBy" className="mt-xs w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {GROUP_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </Card>

      {revenue.isPending && <p className="text-sm text-muted-foreground">Loading...</p>}
      {revenue.isError && (
        <p className="text-sm text-danger-fg">
          {errorMessage(revenue.error, "Failed to load sales")}
        </p>
      )}

      <ListLimitNotice
        result={revenue.data}
        noun="transactions"
        hint="Shorten the date range — totals below cover only the transactions shown."
      />
      {tender.isError && (
        <p className="text-sm text-danger-fg">
          {errorMessage(tender.error, "Failed to load tender mix")}
        </p>
      )}

      {revenue.isSuccess && flatLines.length === 0 && (
        <EmptyState
          title="No sales in this range"
          description="Nothing is seeded here — try a wider date range."
        />
      )}

      {revenue.isSuccess && flatLines.length > 0 && (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-md py-sm">
                  {GROUP_OPTIONS.find((o) => o.value === groupBy)?.label}
                </th>
                <th className="px-md py-sm text-right">Lines</th>
                <th className="px-md py-sm text-right">Revenue</th>
              </tr>
            </thead>
            <tbody>
              {grouped.map((g) => (
                <tr key={g.label} className="border-t border-border">
                  <td className="px-md py-sm text-foreground">{g.label}</td>
                  <td className="px-md py-sm text-right tabular-nums text-muted-foreground">
                    {g.count}
                  </td>
                  <td className="px-md py-sm text-right tabular-nums font-medium text-foreground">
                    {formatZar(g.totalCents)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-border bg-muted">
                <td className="px-md py-sm font-semibold text-foreground">Total</td>
                <td className="px-md py-sm text-right tabular-nums text-muted-foreground">
                  {flatLines.length}
                </td>
                <td className="px-md py-sm text-right tabular-nums font-semibold text-foreground">
                  {formatZar(totalCents)}
                </td>
              </tr>
            </tfoot>
          </table>
        </Card>
      )}

      {tender.isSuccess && tenderMix.length > 0 && (
        <div className="mt-xl">
          <h2 className="mb-sm text-sm font-semibold text-foreground">Tender mix</h2>
          <Card className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-md py-sm">Method</th>
                  <th className="px-md py-sm text-right">Net amount</th>
                </tr>
              </thead>
              <tbody>
                {tenderMix.map(([method, cents]) => (
                  <tr key={method} className="border-t border-border">
                    <td className="px-md py-sm text-foreground">
                      {TENDER_LABEL[method] ?? method}
                    </td>
                    <td className="px-md py-sm text-right tabular-nums">{formatZar(cents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}
    </div>
  );
}
