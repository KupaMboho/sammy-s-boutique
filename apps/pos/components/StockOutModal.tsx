import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, Text, TextInput, View } from "react-native";
import { tapTarget } from "@sammys/ui/tokens";
import { FormScreen } from "./ListScreen";
import { ManagerApprovalModal } from "./ManagerApprovalModal";
import { supabase } from "../lib/supabase";
import { useThisDevice } from "../lib/useThisDevice";
import { useCatalogue } from "../lib/catalogue/useCatalogue";

interface BranchRow {
  id: string;
  trading_name: string | null;
}

/**
 * Sending stock to another branch, from the counter.
 *
 * The person who notices a size has run out is standing at the till, not in the
 * office, so the branch that has spare should be able to send it from there.
 *
 * Manager-gated, unlike Stock in. Receiving is low risk — stock arrives and is
 * counted. Sending removes it from this branch, and if the far end never counts
 * it in it goes missing with a trail pointing at whoever sent it. That is the
 * same reason voids and discounts need a PIN.
 *
 * Online-only for the reason in ADR-018: a transfer is a handshake between two
 * branches, and settling one offline lets both ends disagree about what
 * happened. Selling is unaffected.
 */
export function StockOutModal({ onClose }: { readonly onClose: () => void }) {
  const device = useThisDevice();
  const { catalogue } = useCatalogue();
  const [branches, setBranches] = useState<BranchRow[] | null>(null);
  const [toStoreId, setToStoreId] = useState<string | null>(null);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [approving, setApproving] = useState(false);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!device) return;
    const { data, error: queryError } = await supabase
      .from("stores")
      .select("id, trading_name")
      .eq("is_active", true)
      .neq("id", device.storeId)
      .order("trading_name");
    if (queryError) {
      setError("Could not reach the office. Sending stock needs a connection — try again when you are back online.");
      setBranches([]);
      return;
    }
    setBranches((data ?? []) as BranchRow[]);
  }, [device]);

  useEffect(() => {
    void load();
  }, [load]);

  const lines = Object.entries(quantities)
    .map(([variantId, qty]) => ({ variant_id: variantId, qty: Number(qty) }))
    .filter((line) => Number.isFinite(line.qty) && line.qty > 0);

  async function send(reason: string) {
    // Narrowed here rather than relying on the button being disabled:
    // the state could change between approval and this call.
    if (toStoreId === null || lines.length === 0) return;
    setApproving(false);
    setSending(true);
    setError(null);

    const reference = `TR-${new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" }).replace(/-/g, "")}-${String(Date.now() % 1000).padStart(3, "0")}`;
    const { error: rpcError } = await supabase.rpc("send_stock_transfer", {
      p_to_store_id: toStoreId,
      p_reference: reference,
      p_note: reason,
      p_lines: lines,
    });
    setSending(false);

    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setDone(`${reference} sent. It stays in transit until the other branch counts it in.`);
    setQuantities({});
  }

  const variants = catalogue?.variants ?? [];
  const products = new Map((catalogue?.products ?? []).map((p) => [p.id, p.name]));

  return (
    <FormScreen title="Stock out" onClose={onClose}>
      <Text className="text-sm text-neutral-600">
        Send stock to another branch. It leaves here as soon as it is sent, and only arrives once they
        count it in.
      </Text>

      {done && <Text className="mt-md rounded-md bg-success-bg px-sm py-sm text-sm text-success-fg">{done}</Text>}
      {error && <Text className="mt-md rounded-md bg-danger-bg px-sm py-sm text-sm text-danger-fg">{error}</Text>}

      {branches === null && (
        <View className="items-center py-xl">
          <ActivityIndicator />
        </View>
      )}

      {branches !== null && branches.length === 0 && !error && (
        <Text className="py-xl text-center text-sm text-neutral-500">There is no other branch to send stock to.</Text>
      )}

      {(branches ?? []).length > 0 && (
        <>
          <Text className="mt-md text-sm font-medium text-neutral-700">Send to</Text>
          <View className="mt-xs flex-row flex-wrap gap-sm">
            {(branches ?? []).map((branch) => (
              <Pressable
                key={branch.id}
                onPress={() => setToStoreId(branch.id)}
                className={`rounded-md border px-md py-sm ${toStoreId === branch.id ? "border-navy-500 bg-navy-50" : "border-neutral-300"}`}
                style={{ minHeight: tapTarget.web, justifyContent: "center" }}
              >
                <Text className="text-sm text-neutral-900">{branch.trading_name ?? "Unnamed branch"}</Text>
              </Pressable>
            ))}
          </View>

          <Text className="mt-lg text-sm font-medium text-neutral-700">How many</Text>
          {variants.map((variant) => {
            const onHand = catalogue?.stockByVariant.get(variant.id);
            const available = (onHand?.qty_on_hand ?? 0) - (onHand?.qty_on_hire ?? 0) - (onHand?.qty_reserved ?? 0);
            const label =
              [products.get(variant.product_id), variant.size, variant.type, variant.academic_level, variant.colour, variant.fabric]
                .filter(Boolean)
                .join(" · ") || "Unnamed item";
            const entered = Number.parseInt(quantities[variant.id] ?? "", 10);
            const hasQty = Number.isFinite(entered) && entered > 0;
            return (
              // A bounded row, not a label floating opposite a box.
              //
              // These were two columns pushed to opposite edges of a 1280px
              // screen with nothing between them, so working out which field
              // belonged to which gown meant tracking across empty space, line
              // after line. Each item is now its own card: the pairing is
              // enclosed rather than inferred, and a row with a quantity on it
              // stands out from the rest.
              <View
                key={variant.id}
                className={`mt-sm flex-row items-center justify-between gap-md rounded-md border px-md py-sm ${
                  hasQty ? "border-navy-300 bg-navy-50" : "border-neutral-200 bg-white"
                }`}
              >
                <View className="flex-1">
                  <Text className="text-sm font-medium text-neutral-900">{label}</Text>
                  <Text className="mt-xs text-xs text-neutral-500">{available} on hand</Text>
                </View>
                <TextInput
                  keyboardType="number-pad"
                  placeholder="0"
                  accessibilityLabel={`Quantity to send, ${label}`}
                  value={quantities[variant.id] ?? ""}
                  onChangeText={(value) => setQuantities((q) => ({ ...q, [variant.id]: value }))}
                  className={`w-24 rounded-md border px-sm py-sm text-center text-base text-neutral-900 ${
                    hasQty ? "border-navy-400 bg-white font-semibold" : "border-neutral-300 bg-neutral-50"
                  }`}
                  style={{ minHeight: tapTarget.pos }}
                />
              </View>
            );
          })}

          <Pressable
            onPress={() => setApproving(true)}
            disabled={sending || toStoreId === null || lines.length === 0}
            className="mt-lg items-center rounded-md bg-navy-500 px-md py-sm active:bg-navy-600"
            style={{
              minHeight: 48,
              justifyContent: "center",
              opacity: sending || toStoreId === null || lines.length === 0 ? 0.5 : 1,
            }}
          >
            <Text className="text-base font-semibold text-white">
              {sending ? "Sending..." : `Send ${lines.reduce((n, l) => n + l.qty, 0)} item(s)`}
            </Text>
          </Pressable>
        </>
      )}

      {approving && (
        <ManagerApprovalModal
          action="transfer_stock_out"
          onApproved={(_approverStaffId, reason) => void send(reason)}
          onCancel={() => setApproving(false)}
        />
      )}
    </FormScreen>
  );
}
