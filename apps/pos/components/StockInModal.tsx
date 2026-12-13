import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, Text, TextInput, View } from "react-native";
import { tapTarget } from "@sammys/ui/tokens";
import { FormScreen } from "./ListScreen";
import { supabase } from "../lib/supabase";
import { useThisDevice } from "../lib/useThisDevice";

interface TransferLine {
  variant_id: string;
  qty_sent: number;
  qty_received: number | null;
  product_variants: {
    size: string | null;
    type: string | null;
    academic_level: string | null;
    colour: string | null;
    fabric: string | null;
    products: { name: string } | null;
  } | null;
}

interface IncomingTransfer {
  id: string;
  reference: string;
  note: string | null;
  sent_at: string;
  stock_transfer_lines: TransferLine[];
}

function lineLabel(line: TransferLine): string {
  const v = line.product_variants;
  return [v?.products?.name, v?.size, v?.type, v?.academic_level, v?.colour, v?.fabric].filter(Boolean).join(" · ") || "Unnamed item";
}

/**
 * Counting in stock sent from another branch (ADR-017, ADR-018).
 *
 * This is the receiving half of a transfer: the other shop recorded what left,
 * and nothing arrives here until someone counts it. What they type is what is
 * recorded — if four of five turn up, four is the honest number and the missing
 * one stays visible as a shortfall on the transfer.
 *
 * Deliberately online-only, which is a departure from the rule that everything
 * on the tablet works offline. A transfer is a handshake between two branches;
 * settling it offline lets both ends disagree about whether stock arrived, and
 * that is a state-machine conflict the append-only ledger cannot resolve the way
 * it resolves ordinary events. Selling never waits on this — the gowns are on
 * the counter either way and can be counted in when the connection returns.
 */
/** Counted fewer than were sent — the discrepancy this screen exists to record. */
function isShort(line: { qty_sent: number }, entered: string | undefined): boolean {
  if (entered === undefined || entered.trim() === "") return false;
  const value = Number.parseInt(entered, 10);
  return Number.isFinite(value) && value < line.qty_sent;
}

export function StockInModal({ onClose }: { readonly onClose: () => void }) {
  const device = useThisDevice();
  const [transfers, setTransfers] = useState<IncomingTransfer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [counted, setCounted] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!device) return;
    setError(null);
    const { data, error: queryError } = await supabase
      .from("stock_transfers")
      .select(
        "id, reference, note, sent_at, stock_transfer_lines(variant_id, qty_sent, qty_received, product_variants(size, type, academic_level, colour, fabric, products(name)))",
      )
      .eq("to_store_id", device.storeId)
      .eq("status", "sent")
      .order("sent_at", { ascending: true });

    if (queryError) {
      // Almost always "no connection" in practice, so say what to do rather
      // than surfacing a transport error a cashier cannot act on.
      setError("Could not reach the office. Counting stock in needs a connection — try again when you are back online.");
      setTransfers([]);
      return;
    }
    setTransfers((data ?? []) as unknown as IncomingTransfer[]);
  }, [device]);

  useEffect(() => {
    void load();
  }, [load]);

  async function receive(transfer: IncomingTransfer) {
    setSavingId(transfer.id);
    setError(null);
    const lines = transfer.stock_transfer_lines.map((line) => {
      const typed = counted[`${transfer.id}:${line.variant_id}`];
      // Untouched means "all of it arrived" — the common case, and forcing a
      // cashier to retype numbers that already match invites typos.
      const qty = typed === undefined || typed.trim() === "" ? line.qty_sent : Number(typed);
      return { variant_id: line.variant_id, qty_received: Number.isFinite(qty) && qty >= 0 ? qty : 0 };
    });

    const { error: rpcError } = await supabase.rpc("receive_stock_transfer", {
      p_transfer_id: transfer.id,
      p_lines: lines,
    });
    setSavingId(null);

    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setDone(`${transfer.reference} counted in. Stock is now on this branch.`);
    await load();
  }

  return (
    <FormScreen title="Stock in" onClose={onClose}>
      <Text className="text-sm text-neutral-600">
        Stock sent from another branch. Count what actually arrived — if something is missing, enter what you
        have and it stays recorded as short.
      </Text>

      {done && <Text className="mt-md rounded-md bg-success-bg px-sm py-sm text-sm text-success-fg">{done}</Text>}
      {error && <Text className="mt-md rounded-md bg-danger-bg px-sm py-sm text-sm text-danger-fg">{error}</Text>}

      {transfers === null && (
        <View className="items-center py-xl">
          <ActivityIndicator />
        </View>
      )}

      {transfers !== null && transfers.length === 0 && !error && (
        <Text className="py-xl text-center text-sm text-neutral-500">Nothing on its way from another branch.</Text>
      )}

      {(transfers ?? []).map((transfer) => (
        <View key={transfer.id} className="mt-md rounded-lg border border-neutral-200 p-md">
          <Text className="text-base font-semibold text-neutral-900">{transfer.reference}</Text>
          <Text className="text-xs text-neutral-500">
            Sent {new Date(transfer.sent_at).toLocaleDateString("en-ZA", { timeZone: "Africa/Johannesburg" })}
            {transfer.note ? ` · ${transfer.note}` : ""}
          </Text>

          {transfer.stock_transfer_lines.map((line) => {
            const key = `${transfer.id}:${line.variant_id}`;
            return (
              // Same bounded row as Stock out: counting a delivery in means
              // reading a line and typing beside it, and a label at one edge of
              // the screen with its field at the other is where a miscount comes
              // from. A short count is highlighted, since that is the case that
              // has to be noticed rather than tabbed past.
              <View
                key={line.variant_id}
                className={`mt-sm flex-row items-center justify-between gap-md rounded-md border px-md py-sm ${
                  isShort(line, counted[key]) ? "border-warning-fg bg-warning-bg" : "border-neutral-200 bg-white"
                }`}
              >
                <View className="flex-1">
                  <Text className="text-sm font-medium text-neutral-900">{lineLabel(line)}</Text>
                  <Text className="mt-xs text-xs text-neutral-500">{line.qty_sent} sent</Text>
                </View>
                <TextInput
                  keyboardType="number-pad"
                  placeholder={String(line.qty_sent)}
                  accessibilityLabel={`Quantity counted in, ${lineLabel(line)}`}
                  value={counted[key] ?? ""}
                  onChangeText={(value) => setCounted((c) => ({ ...c, [key]: value }))}
                  className="w-24 rounded-md border border-neutral-300 bg-neutral-50 px-sm py-sm text-center text-base text-neutral-900"
                  style={{ minHeight: tapTarget.pos }}
                />
              </View>
            );
          })}

          <Pressable
            onPress={() => void receive(transfer)}
            disabled={savingId !== null}
            className="mt-md items-center rounded-md bg-navy-500 px-md py-sm active:bg-navy-600"
            style={{ minHeight: 48, justifyContent: "center", opacity: savingId === transfer.id ? 0.6 : 1 }}
          >
            <Text className="text-base font-semibold text-white">
              {savingId === transfer.id ? "Counting in..." : "Count in"}
            </Text>
          </Pressable>
        </View>
      ))}
    </FormScreen>
  );
}
