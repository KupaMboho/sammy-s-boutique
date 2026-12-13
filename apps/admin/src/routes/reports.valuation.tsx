import { useMemo } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { formatZar } from "@sammys/core";
import { PageHeader } from "../components/PageHeader";
import { EmptyState } from "../components/EmptyState";
import { ReportTabs } from "../components/ReportTabs";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { downloadCsv } from "../lib/downloadCsv";
import { supabase } from "../lib/supabase";
import { useExplicitBranchId } from "../lib/useActiveStore";

export const Route = createFileRoute("/reports/valuation")({
  component: ValuationReportPage,
});

interface VariantRow {
  id: string;
  size: string | null;
  type: string | null;
  academic_level: string | null;
  fabric: string | null;
  colour: string | null;
  replacement_value_cents: number | null;
  products: { name: string } | null;
  stock_levels: { qty_on_hand: number; qty_on_hire: number }[];
}

function variantLabel(row: VariantRow): string {
  const parts = [
    row.products?.name,
    row.size,
    row.type,
    row.academic_level,
    row.colour,
    row.fabric,
  ].filter(Boolean);
  return parts.join(" — ") || "Unnamed variant";
}

function ValuationReportPage() {
  // The catalogue is shared across branches but stock is not: product_variants
  // carries no store_id, and its embedded stock_levels returns one row per
  // branch. Reading `stock_levels[0]` valued whichever branch Postgres happened
  // to return first as if it were the whole business.
  const storeId = useExplicitBranchId();

  const variants = useQuery({
    queryKey: ["reports", "valuation", storeId],
    queryFn: async () => {
      let query = supabase
        .from("product_variants")
        .select(
          "id, size, type, academic_level, colour, fabric, replacement_value_cents, products(name), stock_levels(qty_on_hand, qty_on_hire)",
        )
        .eq("is_active", true);
      // A branch is chosen: value that branch's stock. "All branches" (owner
      // only) keeps every row and sums them below, which is the group total the
      // heading then claims. RLS already limits a non-owner to their own shop.
      if (storeId !== null) query = query.eq("stock_levels.store_id", storeId);
      const { data, error } = await query;
      if (error) throw error;
      return data as unknown as VariantRow[];
    },
  });

  const { valued, unvalued, totalCents } = useMemo(() => {
    const rows = variants.data ?? [];
    const withUnits = rows.map((row) => {
      // Summed, not `[0]`: with no branch chosen this is every branch's stock,
      // and with one chosen the filter above has already left a single row.
      const onHand = row.stock_levels.reduce((sum, level) => sum + level.qty_on_hand, 0);
      const onHire = row.stock_levels.reduce((sum, level) => sum + level.qty_on_hire, 0);
      return { row, onHand, onHire, units: onHand + onHire };
    });
    const owned = withUnits.filter((r) => r.units > 0);
    const valuedRows = owned
      .filter((r) => r.row.replacement_value_cents !== null)
      .map((r) => ({ ...r, lineCents: r.units * r.row.replacement_value_cents! }))
      .sort((a, b) => b.lineCents - a.lineCents);
    const unvaluedRows = owned.filter((r) => r.row.replacement_value_cents === null);
    return {
      valued: valuedRows,
      unvalued: unvaluedRows,
      totalCents: valuedRows.reduce((sum, r) => sum + r.lineCents, 0),
    };
  }, [variants.data]);

  function handleExportCsv() {
    const csvRows = valued.map((r) => ({
      Variant: variantLabel(r.row),
      "On hand": r.onHand,
      "On hire": r.onHire,
      "Total units": r.units,
      "Replacement value / unit (R)": (r.row.replacement_value_cents! / 100).toFixed(2),
      "Line total (R)": (r.lineCents / 100).toFixed(2),
    }));
    downloadCsv(`stock-valuation-${new Date().toISOString().slice(0, 10)}.csv`, csvRows);
  }

  return (
    <div>
      <ReportTabs active="valuation" />
      <PageHeader
        title="Stock valuation"
        description="Valued at replacement cost, the only per-item cost figure the catalogue tracks — not a purchase-cost basis."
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

      {variants.isPending && <p className="text-sm text-muted-foreground">Loading...</p>}
      {variants.isError && (
        <p className="text-sm text-danger-fg">
          {variants.error instanceof Error
            ? variants.error.message
            : "Failed to load stock valuation"}
        </p>
      )}

      {variants.isSuccess && (
        <>
          <Card className="p-lg">
            <p className="text-xs uppercase text-muted-foreground">
              Total valued stock (on hand + on hire)
            </p>
            <p className="mt-xs text-3xl font-bold text-foreground">{formatZar(totalCents)}</p>
            {unvalued.length > 0 && (
              <p className="mt-xs text-sm text-warning-fg">
                {unvalued.length} variant{unvalued.length === 1 ? "" : "s"} with stock have no
                replacement value set — excluded from this total, not counted as zero (see below).
              </p>
            )}
          </Card>

          {valued.length === 0 ? (
            <div className="mt-lg">
              <EmptyState
                title="Nothing to value yet"
                description="No active variant with stock on hand or on hire has a replacement value set."
              />
            </div>
          ) : (
            <Card className="mt-lg overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-muted text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-md py-sm">Variant</th>
                    <th className="px-md py-sm text-right">On hand</th>
                    <th className="px-md py-sm text-right">On hire</th>
                    <th className="px-md py-sm text-right">Replacement value / unit</th>
                    <th className="px-md py-sm text-right">Line total</th>
                  </tr>
                </thead>
                <tbody>
                  {valued.map((r) => (
                    <tr key={r.row.id} className="border-t border-border">
                      <td className="px-md py-sm text-foreground">{variantLabel(r.row)}</td>
                      <td className="px-md py-sm text-right tabular-nums text-muted-foreground">
                        {r.onHand}
                      </td>
                      <td className="px-md py-sm text-right tabular-nums text-muted-foreground">
                        {r.onHire}
                      </td>
                      <td className="px-md py-sm text-right tabular-nums text-muted-foreground">
                        {formatZar(r.row.replacement_value_cents!)}
                      </td>
                      <td className="px-md py-sm text-right tabular-nums font-medium text-foreground">
                        {formatZar(r.lineCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}

          {unvalued.length > 0 && (
            <div className="mt-xl">
              <h2 className="mb-sm text-sm font-semibold text-foreground">
                Not valued — no replacement value set
              </h2>
              <Card className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-muted text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-md py-sm">Variant</th>
                      <th className="px-md py-sm text-right">On hand</th>
                      <th className="px-md py-sm text-right">On hire</th>
                    </tr>
                  </thead>
                  <tbody>
                    {unvalued.map((r) => (
                      <tr key={r.row.id} className="border-t border-border">
                        <td className="px-md py-sm text-foreground">{variantLabel(r.row)}</td>
                        <td className="px-md py-sm text-right tabular-nums text-muted-foreground">
                          {r.onHand}
                        </td>
                        <td className="px-md py-sm text-right tabular-nums text-muted-foreground">
                          {r.onHire}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            </div>
          )}
        </>
      )}
    </div>
  );
}
