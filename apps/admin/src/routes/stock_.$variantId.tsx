import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { PageHeader } from "../components/PageHeader";
import { Button } from "@/components/ui/button";
import { EmptyState } from "../components/EmptyState";
import { ListLimitNotice } from "../components/ListLimitNotice";
import { fetchPaged } from "../lib/paged";
import { supabase } from "../lib/supabase";

export const Route = createFileRoute("/stock_/$variantId")({
  component: MovementLedgerPanel,
});

interface MovementRow {
  id: string;
  reason: string;
  qty_delta: number;
  note: string | null;
  occurred_at: string;
  staff: { full_name: string } | null;
}

const REASON_LABEL: Record<string, string> = {
  received: "Received",
  sold: "Sold",
  sale_return: "Sale return",
  hire_out: "Hired out",
  hire_return: "Hire return",
  cleaning_in: "Cleaning in",
  cleaning_out: "Cleaning out",
  adjustment: "Adjustment",
  write_off: "Write-off",
  stocktake: "Stocktake",
  reservation_hold: "Reservation hold",
  reservation_release: "Reservation release",
  void_reversal: "Void reversal",
};

function MovementLedgerPanel() {
  const { variantId } = Route.useParams();
  const navigate = useNavigate();

  const variant = useQuery({
    queryKey: ["product_variants", variantId, "label"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("product_variants")
        .select("size, type, academic_level, colour, fabric, products(name)")
        .eq("id", variantId)
        .single();
      if (error) throw error;
      return data as unknown as {
        size: string | null;
        type: string | null;
        academic_level: string | null;
        fabric: string | null;
        colour: string | null;
        products: { name: string } | null;
      };
    },
  });

  const movements = useQuery({
    queryKey: ["stock_movements", variantId],
    queryFn: async () => {
      // Was a bare .limit(200) with nothing said about it: an append-only audit
      // ledger showing its most recent 200 entries as though that were the whole
      // history — exactly the screen someone opens to settle a stock dispute.
      // Same cap, but the count now lets the page admit what it is hiding.
      const query = supabase
        .from("stock_movements")
        .select("id, reason, qty_delta, note, occurred_at, staff(full_name)", { count: "exact" })
        .eq("variant_id", variantId)
        .order("occurred_at", { ascending: false });
      return fetchPaged<MovementRow>(query, { pageSize: 200 });
    },
  });

  const label = variant.data
    ? [variant.data.products?.name, variant.data.size, variant.data.type, variant.data.academic_level, variant.data.colour, variant.data.fabric]
        .filter(Boolean)
        .join(" — ")
    : "Movement history";

  return (
    <div>
      <PageHeader
        title={label}
        description='Every movement for this variant, newest first. Levels are derived from this ledger, never edited directly.'
        actions={
          <Button variant="ghost" onClick={() => void navigate({ to: "/stock" })}>
            Back to stock
          </Button>
        }
      />
      <ListLimitNotice
        result={movements.data}
        noun="movements"
        hint="Only the most recent are shown — the full ledger is intact in the database."
      />
      {movements.isPending && <p className="text-sm text-muted-foreground">Loading...</p>}
      {movements.isError && (
        <p className="text-sm text-danger-fg">
          {movements.error instanceof Error ? movements.error.message : "Failed to load movement history"}
        </p>
      )}

      {movements.isSuccess && movements.data.rows.length === 0 && (
        <EmptyState
          title="No movements yet"
          description="Every stock change — receiving, sales, hires, returns, adjustments — appears here the moment it happens. Nothing is ever edited or deleted, only added to (CLAUDE.md rule 4)."
        />
      )}

      {movements.isSuccess && movements.data.rows.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-sm py-sm">When</th>
                <th className="px-sm py-sm">Reason</th>
                <th className="px-sm py-sm text-right">Qty</th>
                <th className="px-sm py-sm">Staff</th>
                <th className="px-sm py-sm">Note</th>
              </tr>
            </thead>
            <tbody>
              {movements.data.rows.map((movement) => (
                <tr key={movement.id} className="border-t border-border">
                  <td className="whitespace-nowrap px-sm py-sm text-muted-foreground">
                    {new Date(movement.occurred_at).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg" })}
                  </td>
                  <td className="px-sm py-sm text-foreground">
                    {REASON_LABEL[movement.reason] ?? movement.reason}
                  </td>
                  <td
                    className={
                      "px-sm py-sm text-right tabular-nums font-medium " +
                      (movement.qty_delta < 0 ? "text-danger-fg" : "text-success-fg")
                    }
                  >
                    {movement.qty_delta > 0 ? `+${movement.qty_delta}` : movement.qty_delta}
                  </td>
                  <td className="px-sm py-sm text-muted-foreground">{movement.staff?.full_name ?? "—"}</td>
                  <td className="px-sm py-sm text-muted-foreground">{movement.note ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
