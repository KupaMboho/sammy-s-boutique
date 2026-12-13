import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { OVERRIDE_AUDIT_ACTIONS, formatZar, overrideActionLabel } from "@sammys/core";
import { PageHeader } from "../components/PageHeader";
import { EmptyState } from "../components/EmptyState";
import { ReportTabs } from "../components/ReportTabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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

export const Route = createFileRoute("/reports/exceptions")({
  component: ExceptionsReportPage,
});

type Category = "oversell" | "variance" | "void" | "override";

const CATEGORY_FILTERS: { value: "all" | Category; label: string }[] = [
  { value: "all", label: "All" },
  { value: "oversell", label: "Oversell" },
  { value: "variance", label: "Variance" },
  { value: "void", label: "Void" },
  { value: "override", label: "Override" },
];

const CATEGORY_LABEL: Record<Category, string> = {
  oversell: "Oversell",
  variance: "Variance",
  void: "Void",
  override: "Override",
};

interface ExceptionRow {
  readonly id: string;
  readonly category: Category;
  /** null = ongoing (oversell — a live state, not a period event). */
  readonly occurredAt: string | null;
  readonly summary: string;
  readonly detail: string;
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg" });
}

function ExceptionsReportPage() {
  // Exceptions are things a specific shop must answer for — its oversells, its
  // cash variances, its voids and overrides. Unscoped, a manager's branch was
  // charged with another branch's shortfalls. `null` is the owner's
  // "All branches", where the group view is what is being asked for.
  const storeId = useExplicitBranchId();
  const today = sastDateOnly();
  const [fromDate, setFromDate] = useState(startOfMonthSast());
  const [toDate, setToDate] = useState(today);
  const [category, setCategory] = useState<"all" | Category>("all");
  const { startIso, endIso } = sastRangeBounds(fromDate, toDate);

  const oversold = useQuery({
    queryKey: ["reports", "exceptions", "oversold", storeId],
    queryFn: async () => {
      // The embedded stock_levels is per-branch even though the variant is not.
      let query = supabase
        .from("product_variants")
        .select(
          "id, size, type, academic_level, colour, fabric, reorder_point, products(name), stock_levels(qty_available)",
        )
        .eq("is_active", true);
      if (storeId !== null) query = query.eq("stock_levels.store_id", storeId);
      const { data, error } = await query;
      if (error) throw error;
      return (
        (
          data as unknown as {
            id: string;
            size: string | null;
            type: string | null;
            academic_level: string | null;
            fabric: string | null;
            colour: string | null;
            reorder_point: number;
            products: { name: string } | null;
            stock_levels: { qty_available: number }[];
          }[]
        )
          // Summed rather than `[0]`, which read an arbitrary branch's level.
          .map((row) => ({
            row,
            available: row.stock_levels.reduce((sum, l) => sum + l.qty_available, 0),
          }))
          .filter((r) => r.available < 0)
          .map((r): ExceptionRow => {
            const parts = [
              r.row.products?.name,
              r.row.size,
              r.row.type,
              r.row.academic_level,
              r.row.colour,
              r.row.fabric,
            ].filter(Boolean);
            return {
              id: r.row.id,
              category: "oversell",
              occurredAt: null,
              summary: `${parts.join(" — ") || "Unnamed variant"} — ${r.available} available`,
              detail: `Reorder point: ${r.row.reorder_point}`,
            };
          })
      );
    },
  });

  const variances = useQuery({
    queryKey: ["reports", "exceptions", "variances", startIso, endIso, storeId],
    queryFn: async () => {
      let query = supabase
        .from("shifts")
        .select(
          "id, closed_at, expected_cash_cents, counted_cash_cents, variance_cents, staff:staff!closed_by_staff_id(full_name)",
        )
        .eq("status", "closed")
        .neq("variance_cents", 0)
        .gte("closed_at", startIso)
        .lt("closed_at", endIso);
      if (storeId !== null) query = query.eq("store_id", storeId);
      const { data, error } = await query;
      if (error) throw error;
      return (
        data as unknown as {
          id: string;
          closed_at: string;
          expected_cash_cents: number;
          counted_cash_cents: number;
          variance_cents: number;
          staff: { full_name: string } | null;
        }[]
      ).map((row): ExceptionRow => ({
        id: row.id,
        category: "variance",
        occurredAt: row.closed_at,
        summary: `Shift closed by ${row.staff?.full_name ?? "Unknown"}`,
        detail: `Expected ${formatZar(row.expected_cash_cents)}, counted ${formatZar(row.counted_cash_cents)} — variance ${formatZar(row.variance_cents)}`,
      }));
    },
  });

  const voids = useQuery({
    queryKey: ["reports", "exceptions", "voids", startIso, endIso, storeId],
    queryFn: async () => {
      let query = supabase
        .from("transactions")
        // Explicit FK, as with the audit_log and shifts embeds below: a bare
        // `staff(...)` is ambiguous because transactions reference staff twice
        // (staff_id, approved_by_staff_id) and PostgREST refuses to guess. The
        // actor who performed the void is the one to name here.
        .select(
          "id, occurred_at, device_reference, void_reason, reverses_transaction_id, staff!staff_id(full_name)",
        )
        .eq("type", "void")
        .gte("occurred_at", startIso)
        .lt("occurred_at", endIso);
      if (storeId !== null) query = query.eq("store_id", storeId);
      const { data, error } = await query;
      if (error) throw error;
      const rows = data as unknown as {
        id: string;
        occurred_at: string;
        device_reference: string;
        void_reason: string | null;
        reverses_transaction_id: string | null;
        staff: { full_name: string } | null;
      }[];

      const originalIds = rows
        .map((r) => r.reverses_transaction_id)
        .filter((id): id is string => id !== null);
      let originals: { id: string; device_reference: string }[] = [];
      if (originalIds.length > 0) {
        let originalsQuery = supabase
          .from("transactions")
          .select("id, device_reference")
          .in("id", originalIds);
        if (storeId !== null) originalsQuery = originalsQuery.eq("store_id", storeId);
        const { data: originalRows, error: originalsError } = await originalsQuery;
        if (originalsError) throw originalsError;
        originals = originalRows as { id: string; device_reference: string }[];
      }
      const originalById = new Map(originals.map((o) => [o.id, o.device_reference]));

      return rows.map((row): ExceptionRow => ({
        id: row.id,
        category: "void",
        occurredAt: row.occurred_at,
        summary: `Void ${row.device_reference} by ${row.staff?.full_name ?? "Unknown"}`,
        detail: `Reversed ${row.reverses_transaction_id ? (originalById.get(row.reverses_transaction_id) ?? "—") : "—"} — ${row.void_reason ?? "no reason given"}`,
      }));
    },
  });

  const overrides = useQuery({
    queryKey: ["reports", "exceptions", "overrides", startIso, endIso, storeId],
    queryFn: async () => {
      // Overrides only. `audit_log` also carries routine order-status changes
      // and no-sales, and a void already appears via the voids query above —
      // counting every row here reported one void twice and called moving an
      // order along its workflow a manager override.
      let query = supabase
        .from("audit_log")
        .select("id, occurred_at, action, reason, staff:staff!actor_staff_id(full_name)")
        .in("action", [...OVERRIDE_AUDIT_ACTIONS])
        .gte("occurred_at", startIso)
        .lt("occurred_at", endIso);
      if (storeId !== null) query = query.eq("store_id", storeId);
      const { data, error } = await query;
      if (error) throw error;
      return (
        data as unknown as {
          id: string;
          occurred_at: string;
          action: string;
          reason: string | null;
          staff: { full_name: string } | null;
        }[]
      ).map((row): ExceptionRow => ({
        id: row.id,
        category: "override",
        occurredAt: row.occurred_at,
        summary: `${overrideActionLabel(row.action)} by ${row.staff?.full_name ?? "Unknown"}`,
        detail: row.reason ?? "—",
      }));
    },
  });

  const loading =
    oversold.isPending || variances.isPending || voids.isPending || overrides.isPending;
  const anyError = oversold.isError || variances.isError || voids.isError || overrides.isError;

  const rows = useMemo(() => {
    const all = [
      ...(oversold.data ?? []),
      ...(variances.data ?? []),
      ...(voids.data ?? []),
      ...(overrides.data ?? []),
    ];
    const filtered = category === "all" ? all : all.filter((r) => r.category === category);
    return filtered.sort((a, b) => {
      if (a.occurredAt === null && b.occurredAt === null) return 0;
      if (a.occurredAt === null) return -1;
      if (b.occurredAt === null) return 1;
      return b.occurredAt.localeCompare(a.occurredAt);
    });
  }, [oversold.data, variances.data, voids.data, overrides.data, category]);

  function handleExportCsv() {
    const csvRows = rows.map((row) => ({
      Category: CATEGORY_LABEL[row.category],
      When: row.occurredAt ? formatDateTime(row.occurredAt) : "Ongoing",
      Summary: row.summary,
      Detail: row.detail,
    }));
    downloadCsv(`exceptions-${fromDate}-to-${toDate}.csv`, csvRows);
  }

  return (
    <div>
      <ReportTabs active="exceptions" />
      <PageHeader
        title="Exceptions"
        description="Offline oversell (live), plus shift variances, voids and manager overrides for the selected period."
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
        <div>
          <label
            className="block text-xs font-medium uppercase text-muted-foreground"
            htmlFor="category"
          >
            Category
          </label>
          <Select
            value={category}
            onValueChange={(value) => setCategory(value as "all" | Category)}
          >
            <SelectTrigger id="category" className="mt-xs w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CATEGORY_FILTERS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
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
            From (variance/void/override)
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
          title="No exceptions"
          description="Nothing oversold right now, and no variances, voids or overrides in this range."
        />
      )}

      {!loading && !anyError && rows.length > 0 && (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-md py-sm">Category</th>
                <th className="px-md py-sm">When</th>
                <th className="px-md py-sm">Summary</th>
                <th className="px-md py-sm">Detail</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={`${row.category}-${row.id}`} className="border-t border-border">
                  <td className="px-md py-sm">
                    <Badge variant="destructive">{CATEGORY_LABEL[row.category]}</Badge>
                  </td>
                  <td className="whitespace-nowrap px-md py-sm text-muted-foreground">
                    {row.occurredAt ? formatDateTime(row.occurredAt) : "Ongoing"}
                  </td>
                  <td className="px-md py-sm text-foreground">{row.summary}</td>
                  <td className="px-md py-sm text-muted-foreground">{row.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
