import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { tapTarget } from "@sammys/ui/tokens";
import { formatZar } from "@sammys/core";
import { searchRefundableSales, type PastSale } from "../lib/checkout/saleLookup";
import { loadRefundableLines, type RefundableLineWithHistory } from "../lib/checkout/refundTransaction";
import { FormScreen } from "./ListScreen";

export interface ExchangeReturn {
  readonly originalTransactionId: string;
  readonly reference: string;
  readonly lines: readonly { variantId: string; description: string; qty: number; unitPriceCents: number }[];
  readonly creditCents: number;
}

/**
 * What the customer is handing back, as part of an exchange.
 *
 * Searched by phone rather than receipt number, because that is what a customer
 * remembers (BRIEF §3) — and unlike Recent sales, this looks across every shift,
 * since a gown bought on Tuesday is exchanged on Thursday by someone else's
 * till.
 *
 * Quantities are capped at what remains refundable, so the same gown cannot be
 * returned twice across two visits. That check lives in packages/core and is the
 * same one the refund screen uses.
 */
export function ExchangeReturnModal({
  onConfirm,
  onClose,
}: {
  readonly onConfirm: (result: ExchangeReturn) => void;
  readonly onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [sales, setSales] = useState<readonly PastSale[]>([]);
  const [searching, setSearching] = useState(false);
  const [chosen, setChosen] = useState<PastSale | null>(null);
  const [lines, setLines] = useState<readonly RefundableLineWithHistory[] | null>(null);
  const [qty, setQty] = useState<Record<string, number>>({});

  // Shared with the Refunds tab — one definition of "a sale you can hand money
  // back against", so the two cannot drift apart.
  const search = useCallback(async () => {
    setSearching(true);
    try {
      setSales(await searchRefundableSales(query));
    } catch {
      setSales([]);
    } finally {
      setSearching(false);
    }
  }, [query]);

  useEffect(() => {
    if (chosen === null) return;
    let cancelled = false;
    void (async () => {
      const loaded = await loadRefundableLines(chosen.id);
      if (!cancelled) {
        setLines(loaded);
        setQty({});
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [chosen]);

  const remaining = (line: RefundableLineWithHistory): number => line.originalQty - line.alreadyRefundedQty;

  const creditCents = useMemo(
    () =>
      (lines ?? []).reduce((sum, line) => sum + (qty[line.variantId] ?? 0) * line.unitPriceCents, 0),
    [lines, qty],
  );

  const anySelected = Object.values(qty).some((n) => n > 0);

  if (chosen !== null) {
    return (
      <FormScreen title={`Returning from ${chosen.device_reference}`} onClose={() => setChosen(null)}>
        <Text className="text-sm text-neutral-600">
          Tick what is coming back. Anything already refunded from this sale is not offered again.
        </Text>

        {lines === null && <Text className="mt-md text-sm text-neutral-500">Loading...</Text>}

        {lines !== null && lines.length === 0 && (
          <Text className="mt-md text-sm text-neutral-500">
            Nothing on this sale can be returned — it may all have been refunded already.
          </Text>
        )}

        <View className="mt-md">
          {(lines ?? []).map((line) => {
            const max = remaining(line);
            const picked = qty[line.variantId] ?? 0;
            if (max <= 0) return null;
            return (
              <View
                key={line.variantId}
                className="mb-xs flex-row items-center justify-between rounded-md border border-neutral-200 px-md py-sm"
              >
                <View className="flex-1 pr-sm">
                  <Text className="text-sm text-neutral-900">{line.description}</Text>
                  <Text className="text-xs text-neutral-500">
                    {formatZar(line.unitPriceCents)} each · {max} of {line.originalQty} can come back
                  </Text>
                </View>
                <View className="flex-row items-center gap-sm">
                  <Pressable
                    onPress={() => setQty((p) => ({ ...p, [line.variantId]: Math.max(0, picked - 1) }))}
                    style={{ width: 36, height: 36, alignItems: "center", justifyContent: "center" }}
                    className="rounded-full bg-neutral-100 active:bg-neutral-200"
                  >
                    <Text className="text-base text-neutral-700">−</Text>
                  </Pressable>
                  <Text className="w-6 text-center text-sm font-medium tabular-nums">{picked}</Text>
                  <Pressable
                    onPress={() => setQty((p) => ({ ...p, [line.variantId]: Math.min(max, picked + 1) }))}
                    style={{ width: 36, height: 36, alignItems: "center", justifyContent: "center" }}
                    className="rounded-full bg-neutral-100 active:bg-neutral-200"
                  >
                    <Text className="text-base text-neutral-700">+</Text>
                  </Pressable>
                </View>
              </View>
            );
          })}
        </View>

        <View className="mt-md flex-row items-center justify-between border-t border-neutral-100 pt-sm">
          <Text className="text-sm text-neutral-600">Coming back</Text>
          <Text className="text-lg font-semibold text-neutral-900">{formatZar(creditCents)}</Text>
        </View>

        <View className="mt-lg flex-row justify-end gap-sm">
          <Pressable onPress={() => setChosen(null)} className="rounded-md px-md py-sm" style={{ minHeight: 48, justifyContent: "center" }}>
            <Text className="text-sm text-neutral-600">Back</Text>
          </Pressable>
          <Pressable
            onPress={() =>
              onConfirm({
                originalTransactionId: chosen.id,
                reference: chosen.device_reference,
                creditCents,
                lines: (lines ?? [])
                  .filter((line) => (qty[line.variantId] ?? 0) > 0)
                  .map((line) => ({
                    variantId: line.variantId,
                    description: line.description,
                    qty: qty[line.variantId] ?? 0,
                    unitPriceCents: line.unitPriceCents,
                  })),
              })
            }
            disabled={!anySelected}
            className="rounded-md bg-navy-500 px-md py-sm active:bg-navy-600"
            style={{ minHeight: 48, justifyContent: "center", opacity: anySelected ? 1 : 0.5 }}
          >
            <Text className="text-sm font-medium text-white">Use this return</Text>
          </Pressable>
        </View>
      </FormScreen>
    );
  }

  return (
    <FormScreen title="Find the original sale" onClose={onClose}>
      <Text className="text-sm text-neutral-600">
        Search by the customer&rsquo;s phone number — that is what they remember. A receipt number or name
        works too.
      </Text>
      <View className="mt-md flex-row gap-sm">
        <TextInput
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={() => void search()}
          placeholder="065 500 8302"
          autoFocus
          className="flex-1 rounded-md border border-neutral-300 px-sm py-sm text-base"
          style={{ minHeight: tapTarget.web }}
        />
        <Pressable
          onPress={() => void search()}
          className="rounded-md bg-navy-500 px-md active:bg-navy-600"
          style={{ minHeight: tapTarget.web, justifyContent: "center" }}
        >
          <Text className="text-sm font-medium text-white">Search</Text>
        </Pressable>
      </View>

      <View className="mt-md">
        {searching && <Text className="text-sm text-neutral-500">Searching...</Text>}
        {!searching && query.trim() !== "" && sales.length === 0 && (
          <Text className="text-sm text-neutral-500">
            No sale matches that. A sale made on another tablet only appears here once this one has synced.
          </Text>
        )}
        {sales.map((sale) => (
          <Pressable
            key={sale.id}
            onPress={() => setChosen(sale)}
            className="mb-xs rounded-md border border-neutral-200 px-md py-sm active:bg-neutral-50"
            style={{ minHeight: tapTarget.pos, justifyContent: "center" }}
          >
            <Text className="text-sm font-medium text-neutral-900">
              {sale.device_reference} · {formatZar(sale.total_cents)}
            </Text>
            <Text className="text-xs text-neutral-500">
              {new Date(sale.occurred_at).toLocaleString("en-ZA")}
              {sale.customer_name !== null ? ` · ${sale.customer_name}` : ""}
            </Text>
          </Pressable>
        ))}
      </View>
    </FormScreen>
  );
}
