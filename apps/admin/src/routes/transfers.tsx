import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { PageHeader } from "../components/PageHeader";
import { EmptyState } from "../components/EmptyState";
import { Modal } from "../components/Modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "../lib/auth";
import { getActiveStoreId } from "../lib/activeStore";
import { errorMessage } from "../lib/errorMessage";
import { supabase } from "../lib/supabase";

export const Route = createFileRoute("/transfers")({
  component: TransfersPage,
});

interface StoreRow {
  id: string;
  trading_name: string | null;
}

interface TransferRow {
  id: string;
  store_id: string;
  to_store_id: string;
  reference: string;
  status: "sent" | "received" | "cancelled";
  note: string | null;
  sent_at: string;
  received_at: string | null;
  stock_transfer_lines: { variant_id: string; qty_sent: number; qty_received: number | null }[];
}

interface VariantRow {
  id: string;
  size: string | null;
  type: string | null;
  academic_level: string | null;
  colour: string | null;
  fabric: string | null;
  products: { name: string } | null;
  stock_levels: { qty_on_hand: number }[];
}

function variantLabel(v: VariantRow): string {
  return [v.products?.name, v.size, v.type, v.academic_level, v.colour, v.fabric].filter(Boolean).join(" — ") || "Unnamed variant";
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-ZA", { timeZone: "Africa/Johannesburg" });
}

/**
 * Stock moving between branches (ADR-017).
 *
 * A transfer is two events: what left here, and what the other branch counted
 * in. This screen owns the first and reports the second, so the shortfall — the
 * difference between them — is visible on the row rather than needing to be
 * worked out.
 */
function TransfersPage() {
  const queryClient = useQueryClient();
  const { storeId } = useAuth();
  // The branch being acted as — mirrors ebc.acting_store_id() in SQL. An owner
  // has a selected branch; a manager has only their own and never sees the
  // switcher, so relying on the selection alone left them with their own branch
  // in the destination list (the database refused it) and no sense of which way
  // a transfer was going.
  const actingStoreId = getActiveStoreId() ?? storeId ?? null;
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const stores = useQuery({
    queryKey: ["stores", "transfers"],
    queryFn: async () => {
      const { data, error } = await supabase.from("stores").select("id, trading_name").eq("is_active", true).order("trading_name");
      if (error) throw error;
      return data as StoreRow[];
    },
  });

  const transfers = useQuery({
    queryKey: ["stock_transfers"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("stock_transfers")
        .select("id, store_id, to_store_id, reference, status, note, sent_at, received_at, stock_transfer_lines(variant_id, qty_sent, qty_received)")
        .order("sent_at", { ascending: false });
      if (error) throw error;
      return data as unknown as TransferRow[];
    },
  });

  const storeName = useMemo(
    () => new Map((stores.data ?? []).map((s) => [s.id, s.trading_name ?? "Unnamed branch"])),
    [stores.data],
  );

  const rows = transfers.data ?? [];

  return (
    <div>
      <PageHeader
        title="Stock transfers"
        description="Stock moving between branches. It leaves when sent and arrives only when the receiving branch counts it in — in between, it is in transit."
        actions={<Button onClick={() => setCreating(true)}>Send stock</Button>}
      />

      {notice && (
        <p className="mb-md rounded-md bg-info-bg px-sm py-sm text-sm text-info-fg">
          {notice}{" "}
          <button type="button" onClick={() => setNotice(null)} className="underline">
            Dismiss
          </button>
        </p>
      )}
      {transfers.isError && (
        <p className="mb-md text-sm text-danger-fg">{errorMessage(transfers.error, "Could not load transfers")}</p>
      )}
      {transfers.isPending && <p className="text-sm text-muted-foreground">Loading...</p>}

      {transfers.isSuccess && rows.length === 0 && (
        <EmptyState
          title="No transfers yet"
          description="When one branch runs short and another has spare, send stock across and record what actually arrives."
        />
      )}

      {rows.length > 0 && (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-md py-sm">Reference</th>
                <th className="px-md py-sm">Route</th>
                <th className="px-md py-sm">Sent</th>
                <th className="px-md py-sm text-right">Sent</th>
                <th className="px-md py-sm text-right">Received</th>
                <th className="px-md py-sm">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const sent = row.stock_transfer_lines.reduce((n, l) => n + l.qty_sent, 0);
                const received = row.stock_transfer_lines.reduce((n, l) => n + (l.qty_received ?? 0), 0);
                const shortfall = row.status === "received" ? sent - received : 0;
                const outbound = row.store_id === actingStoreId;
                return (
                  <tr key={row.id} className="border-t border-border">
                    <td className="px-md py-sm font-medium text-foreground">{row.reference}</td>
                    <td className="px-md py-sm">
                      <span className="flex items-center gap-xs text-muted-foreground">
                        {storeName.get(row.store_id) ?? "—"}
                        <ArrowRight size={14} className="shrink-0" />
                        {storeName.get(row.to_store_id) ?? "—"}
                      </span>
                      {/* Which way it is going relative to the branch on screen —
                          the same transfer is an outgoing to one shop and an
                          incoming to the other. */}
                      {actingStoreId && (
                        <span className="text-xs text-muted-foreground">{outbound ? "Outgoing" : "Incoming"}</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-md py-sm text-muted-foreground">{formatDate(row.sent_at)}</td>
                    <td className="px-md py-sm text-right tabular-nums">{sent}</td>
                    <td className="px-md py-sm text-right tabular-nums">
                      {row.status === "received" ? received : "—"}
                    </td>
                    <td className="px-md py-sm">
                      {row.status === "sent" && <Badge variant="warning">In transit</Badge>}
                      {row.status === "cancelled" && <Badge variant="outline">Cancelled</Badge>}
                      {row.status === "received" &&
                        (shortfall > 0 ? (
                          // The number worth surfacing: stock that left one shop
                          // and never reached the other.
                          <Badge variant="destructive">{shortfall} short</Badge>
                        ) : (
                          <Badge variant="success">Received</Badge>
                        ))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}

      {creating && (
        <SendStockModal
          fromStoreId={actingStoreId}
          stores={(stores.data ?? []).filter((s) => s.id !== actingStoreId)}
          onClose={() => setCreating(false)}
          onSent={async (reference) => {
            setCreating(false);
            setNotice(`${reference} sent. It shows as in transit until the receiving branch counts it in.`);
            await queryClient.invalidateQueries({ queryKey: ["stock_transfers"] });
          }}
        />
      )}
    </div>
  );
}

function SendStockModal({
  fromStoreId,
  stores,
  onClose,
  onSent,
}: {
  /** The branch the stock leaves. "On hand" must be this branch's figure and
   * nothing else — summed across branches it would offer stock to send that
   * this shop does not have. */
  readonly fromStoreId: string | null;
  readonly stores: readonly StoreRow[];
  readonly onClose: () => void;
  readonly onSent: (reference: string) => void | Promise<void>;
}) {
  const [toStoreId, setToStoreId] = useState("");
  const [reference, setReference] = useState(`TR-${new Date().toLocaleDateString("en-CA").replace(/-/g, "")}`);
  const [note, setNote] = useState("");
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const variants = useQuery({
    queryKey: ["product_variants", "transfer", fromStoreId],
    queryFn: async () => {
      const { data, error: queryError } = await supabase
        .from("product_variants")
        .select("id, size, type, academic_level, colour, fabric, products(name), stock_levels(qty_on_hand)")
        .eq("is_active", true)
        // Embedded stock_levels returns a row per branch; without this the
        // "On hand" column was whichever branch came back first.
        .eq("stock_levels.store_id", fromStoreId ?? "");
      if (queryError) throw queryError;
      return data as unknown as VariantRow[];
    },
    enabled: fromStoreId !== null,
  });

  const lines = Object.entries(quantities)
    .map(([variantId, qty]) => ({ variant_id: variantId, qty: Number(qty) }))
    .filter((l) => Number.isFinite(l.qty) && l.qty > 0);

  const send = useMutation({
    mutationFn: async () => {
      const { error: rpcError } = await supabase.rpc("send_stock_transfer", {
        p_to_store_id: toStoreId,
        p_reference: reference.trim(),
        p_note: note.trim(),
        p_lines: lines,
      });
      if (rpcError) throw rpcError;
    },
    onSuccess: () => void onSent(reference.trim()),
    onError: (mutationError) => setError(errorMessage(mutationError, "Could not send the stock")),
  });

  const rows = variants.data ?? [];

  return (
    <Modal title="Send stock to another branch" onClose={onClose}>
      <div className="grid gap-md">
        <div>
          <label className="block text-sm font-medium text-foreground">Send to</label>
          <Select value={toStoreId} onValueChange={setToStoreId}>
            <SelectTrigger className="mt-xs">
              <SelectValue placeholder="Choose a branch" />
            </SelectTrigger>
            <SelectContent>
              {stores.map((store) => (
                <SelectItem key={store.id} value={store.id}>
                  {store.trading_name ?? "Unnamed branch"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="grid grid-cols-2 gap-md">
          <div>
            <label className="block text-sm font-medium text-foreground" htmlFor="ref">
              Reference
            </label>
            <Input id="ref" className="mt-xs" value={reference} onChange={(e) => setReference(e.target.value)} />
          </div>
          <div>
            <label className="block text-sm font-medium text-foreground" htmlFor="note">
              Note
            </label>
            <Input id="note" className="mt-xs" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" />
          </div>
        </div>

        {variants.isPending && <p className="text-sm text-muted-foreground">Loading stock...</p>}

        {rows.length > 0 && (
          <div className="max-h-[40vh] overflow-y-auto rounded-lg border border-border">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 bg-muted text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-sm py-sm">Variant</th>
                  <th className="px-sm py-sm text-right">On hand</th>
                  <th className="px-sm py-sm text-right">Send</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((variant) => {
                  // At most one row: the query filters the embed to fromStoreId.
                  const onHand = variant.stock_levels[0]?.qty_on_hand ?? 0;
                  return (
                    <tr key={variant.id} className="border-t border-border">
                      <td className="px-sm py-sm text-foreground">{variantLabel(variant)}</td>
                      <td className="px-sm py-sm text-right tabular-nums text-muted-foreground">{onHand}</td>
                      <td className="px-sm py-sm text-right">
                        <Input
                          inputMode="numeric"
                          placeholder="0"
                          className="w-20 text-right"
                          value={quantities[variant.id] ?? ""}
                          onChange={(e) => setQuantities((q) => ({ ...q, [variant.id]: e.target.value }))}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Sending more than is on hand is allowed and recorded, exactly as an
            offline oversell is (BRIEF §5.2): the shop knows what is on its own
            shelf better than the ledger does mid-count. It surfaces afterwards
            rather than being blocked here. */}
        {error && <p className="text-sm text-danger-fg">{error}</p>}

        <div className="mt-lg flex items-center justify-between gap-sm">
          <p className="text-sm text-muted-foreground">
            {lines.length === 0 ? "Nothing selected yet" : `${lines.reduce((n, l) => n + l.qty, 0)} item(s) across ${lines.length} line(s)`}
          </p>
          <div className="flex gap-sm">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              disabled={send.isPending || toStoreId === "" || reference.trim() === "" || lines.length === 0}
              onClick={() => send.mutate()}
            >
              {send.isPending ? "Sending..." : "Send stock"}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
