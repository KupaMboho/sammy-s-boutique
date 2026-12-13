import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PageHeader } from "../components/PageHeader";
import { EmptyState } from "../components/EmptyState";
import { Pagination } from "../components/Pagination";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { errorMessage } from "../lib/errorMessage";
import { PAGE_SIZE, fetchPaged } from "../lib/paged";
import { supabase } from "../lib/supabase";
import { useActiveStoreId } from "../lib/useActiveStore";

export const Route = createFileRoute("/reservations")({
  component: ReservationsPage,
});

type ReservationStatus = "active" | "cancelled" | "converted" | "expired";

interface ReservationLineRow {
  qty: number;
  product_variants: { size: string | null; type: string | null; academic_level: string | null; colour: string | null; fabric: string | null; products: { name: string } | null } | null;
}

interface ReservationRow {
  id: string;
  collection_date: string;
  expires_at: string;
  status: ReservationStatus;
  note: string | null;
  customers: { full_name: string; phone: string } | null;
  reservation_lines: ReservationLineRow[];
}

const STATUS_FILTERS: { value: "all" | ReservationStatus; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "converted", label: "Converted" },
  { value: "cancelled", label: "Cancelled" },
  { value: "expired", label: "Expired" },
  { value: "all", label: "All statuses" },
];

function lineLabel(line: ReservationLineRow): string {
  const v = line.product_variants;
  const parts = [v?.products?.name, v?.size, v?.type, v?.academic_level, v?.colour, v?.fabric].filter(Boolean);
  return `${parts.join(" — ") || "Unnamed variant"} × ${line.qty}`;
}

function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("en-ZA", { timeZone: "Africa/Johannesburg" });
}

/** Surfaces the real Postgrest/validation reason instead of a generic "Save failed". */
type ReservationRowWithVariants = ReservationRow & {
  reservation_lines: (ReservationLineRow & { variant_id: string })[];
};

/**
 * No pg_cron job releases an expired hold automatically (ADR-003 names an
 * "expiry job" as a consequence, but nothing implements one) — expiry is
 * lazy, on-read, the same as apps/pos/lib/reservations/reservationLookup.ts.
 * Whoever next loads this list is the one that notices and releases a stale
 * hold; independent of the tablet's own lazy check, not sharing state with it.
 */
async function releaseExpiredHolds(storeId: string, rows: readonly ReservationRowWithVariants[]): Promise<void> {
  const nowIso = new Date().toISOString();
  const expired = rows.filter((row) => row.status === "active" && row.expires_at < nowIso);
  if (expired.length === 0) return;

  for (const row of expired) {
    for (const line of row.reservation_lines) {
      const { error: movementError } = await supabase.from("stock_movements").insert({
        store_id: storeId,
        variant_id: line.variant_id,
        reason: "reservation_release",
        qty_delta: line.qty,
        source_table: "reservations",
        source_id: row.id,
        occurred_at: nowIso,
      });
      if (movementError) throw movementError;
    }
    const { error: statusError } = await supabase.from("reservations").update({ status: "expired" }).eq("id", row.id);
    if (statusError) throw statusError;
    row.status = "expired";
  }
}

function ReservationsPage() {
  const storeId = useActiveStoreId();
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<"all" | ReservationStatus>("active");
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(0);

  // A page number only means anything against the filter that produced it.
  useEffect(() => {
    setPage(0);
  }, [statusFilter]);

  const reservations = useQuery({
    queryKey: ["reservations", statusFilter, page],
    queryFn: async () => {
      let query = supabase
        .from("reservations")
        .select(
          "id, collection_date, expires_at, status, note, customers(full_name, phone), reservation_lines(qty, variant_id, product_variants(size, type, academic_level, colour, fabric, products(name)))",
          // "all" matches every reservation ever taken, so bound the read.
          { count: "exact" },
        )
        .order("collection_date", { ascending: true });
      if (statusFilter !== "all") query = query.eq("status", statusFilter);

      const paged = await fetchPaged<ReservationRowWithVariants>(query, { page, pageSize: PAGE_SIZE });

      // Expiry sweeps only what was fetched. That is the honest behaviour for a
      // bounded read — releasing holds it cannot see would be worse — and the
      // truncation notice tells the reader the page is partial.
      if (storeId) await releaseExpiredHolds(storeId, paged.rows);
      return paged;
    },
  });

  const cancel = useMutation({
    mutationFn: async (reservationId: string) => {
      const { error: mutationError } = await supabase.from("reservations").update({ status: "cancelled" }).eq("id", reservationId);
      if (mutationError) throw mutationError;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["reservations"] });
    },
    onError: (mutationError) => setError(errorMessage(mutationError)),
  });

  const grouped = useMemo(() => {
    const rows = reservations.data?.rows ?? [];
    const groups: { date: string; rows: ReservationRow[] }[] = [];
    for (const row of rows) {
      const last = groups.at(-1);
      if (last && last.date === row.collection_date) {
        last.rows.push(row);
      } else {
        groups.push({ date: row.collection_date, rows: [row] });
      }
    }
    return groups;
  }, [reservations.data]);

  return (
    <div>
      <PageHeader
        title="Reservations"
        description="A walk-in customer holding a gown for later collection (ADR-003) — a soft hold on stock, never a sale."
      />

      <Card className="mb-lg flex items-end gap-md p-md">
        <div>
          <label className="block text-xs font-medium uppercase text-muted-foreground" htmlFor="status">
            Status
          </label>
          <Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as "all" | ReservationStatus)}>
            <SelectTrigger id="status" className="mt-xs w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUS_FILTERS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </Card>

      {error && (
        <p className="mb-md rounded-md bg-danger-bg px-sm py-sm text-sm text-danger-fg">
          {error}{" "}
          <button type="button" onClick={() => setError(null)} className="underline">
            Dismiss
          </button>
        </p>
      )}

      {reservations.isPending && <p className="text-sm text-muted-foreground">Loading...</p>}
      {reservations.isError && (
        <p className="text-sm text-danger-fg">{errorMessage(reservations.error, "Failed to load reservations")}</p>
      )}


      {reservations.isSuccess && grouped.length === 0 && (
        <EmptyState
          title="No reservations match these filters"
          description="Nothing is seeded here — this list only ever shows real reservations taken at the counter."
        />
      )}

      {grouped.map((group) => (
        <div key={group.date} className="mb-lg">
          <h2 className="mb-sm text-sm font-semibold text-foreground">{formatDate(group.date)}</h2>
          <Card className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-md py-sm">Customer</th>
                  <th className="px-md py-sm">Items</th>
                  <th className="px-md py-sm">Status</th>
                  <th className="px-md py-sm"></th>
                </tr>
              </thead>
              <tbody>
                {group.rows.map((row) => (
                  <tr key={row.id} className="border-t border-border">
                    <td className="px-md py-sm">
                      <p className="text-foreground">{row.customers?.full_name ?? "Unknown customer"}</p>
                      <p className="text-xs text-muted-foreground">{row.customers?.phone}</p>
                    </td>
                    <td className="px-md py-sm text-muted-foreground">
                      {row.reservation_lines.map(lineLabel).join(", ")}
                    </td>
                    <td className="px-md py-sm capitalize text-muted-foreground">{row.status}</td>
                    <td className="px-md py-sm text-right">
                      {row.status === "active" && (
                        <Button
                          variant="link"
                          size="sm"
                          className="text-danger-fg"
                          onClick={() => {
                            if (confirm("Cancel this reservation? The stock hold will be released.")) {
                              cancel.mutate(row.id);
                            }
                          }}
                        >
                          Cancel
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      ))}

      <Pagination result={reservations.data} onPageChange={setPage} noun="reservations" />
    </div>
  );
}
