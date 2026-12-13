import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { tapTarget } from "@sammys/ui/tokens";
import type { Catalogue } from "../lib/catalogue/useCatalogue";
import { cancelReservation } from "../lib/reservations/reservationActions";
import { type ReservationLineForCollection, loadReservationLines } from "../lib/reservations/reservationLookup";
import type { SelectedReservation } from "./ReservationsSearchModal";
import { FormScreen } from "./ListScreen";

export interface CollectedReservationLine {
  readonly variantId: string;
  readonly description: string;
  readonly qty: number;
  readonly unitPriceCents: number;
  readonly kind?: "hire";
  readonly depositCentsPerUnit?: number;
}

function isSellableNow(salePriceCents: number | null): boolean {
  return salePriceCents !== null;
}
function isHireableNow(hirePriceCents: number | null): boolean {
  return hirePriceCents !== null;
}

/**
 * A reservation never recorded a price or a sale/hire choice — both are
 * resolved here, at collection time, against the catalogue's current
 * pricing. A variant that's only ever sellable or only ever hireable
 * resolves on its own; one that's genuinely both needs an explicit choice
 * (same "never guess" rule ProductGrid already applies), captured inline
 * before "Collect" is enabled.
 */
export function ReservationDetailModal({
  selection,
  storeId,
  deviceId,
  staffId,
  catalogue,
  onClose,
  onCancelled,
  onCollect,
}: {
  readonly selection: SelectedReservation;
  readonly storeId: string;
  readonly deviceId: string;
  readonly staffId: string;
  readonly catalogue: Catalogue;
  readonly onClose: () => void;
  readonly onCancelled: () => void;
  readonly onCollect: (reservationId: string, lines: readonly CollectedReservationLine[]) => void;
}) {
  const [lines, setLines] = useState<readonly ReservationLineForCollection[] | null>(null);
  const [kindChoices, setKindChoices] = useState<Record<string, "sale" | "hire">>({});
  const [cancelling, setCancelling] = useState(false);
  const [confirmingCancel, setConfirmingCancel] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadReservationLines(selection.reservation.id).then((rows) => {
      if (!cancelled) setLines(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [selection.reservation.id]);

  async function handleCancel() {
    setCancelling(true);
    try {
      await cancelReservation({ reservationId: selection.reservation.id, storeId, deviceId, staffId });
      onCancelled();
    } finally {
      setCancelling(false);
    }
  }

  const resolved = (lines ?? []).map((line) => {
    const variant = catalogue.variants.find((v) => v.id === line.variantId);
    const sellable = isSellableNow(variant?.sale_price_cents ?? null);
    const hireable = isHireableNow(variant?.hire_price_cents ?? null);
    const dual = sellable && hireable;
    const kind = dual ? kindChoices[line.id] : sellable ? "sale" : hireable ? "hire" : undefined;
    return { line, variant, sellable, hireable, dual, kind };
  });

  const canCollect = lines !== null && lines.length > 0 && resolved.every((r) => r.kind !== undefined);

  function handleCollect() {
    const collected: CollectedReservationLine[] = resolved
      .filter((r) => r.kind !== undefined && r.variant)
      .map((r) => {
        const variant = r.variant!;
        if (r.kind === "hire") {
          return {
            variantId: r.line.variantId,
            description: `${r.line.description} — Hire`,
            qty: r.line.qty,
            unitPriceCents: variant.hire_price_cents!,
            kind: "hire" as const,
            depositCentsPerUnit: variant.deposit_cents ?? 0,
          };
        }
        return {
          variantId: r.line.variantId,
          description: r.line.description,
          qty: r.line.qty,
          unitPriceCents: variant.sale_price_cents!,
        };
      });
    onCollect(selection.reservation.id, collected);
  }

  return (
    <FormScreen title={selection.customerName} onClose={onClose}>
      <Text className="text-xs text-neutral-500">{selection.customerPhone}</Text>
      <Text className="mt-xs text-sm font-medium text-neutral-900">
        Collect by {selection.reservation.collectionDate}
      </Text>

      {lines === null ? (
        <Text className="mt-md text-sm text-neutral-500">Loading...</Text>
      ) : (
        <View className="mt-md gap-sm">
          {resolved.map(({ line, dual, sellable, hireable, kind }) => (
            <View key={line.id} className="rounded-md border border-neutral-200 px-md py-sm">
              <View className="flex-row justify-between">
                <Text className="text-sm font-medium text-neutral-900">{line.description}</Text>
                <Text className="text-sm text-neutral-500">× {line.qty}</Text>
              </View>
              {dual ? (
                <View className="mt-xs flex-row gap-sm">
                  <Pressable
                    onPress={() => setKindChoices((prev) => ({ ...prev, [line.id]: "sale" }))}
                    className={`flex-1 items-center rounded-md border py-xs ${kind === "sale" ? "border-navy-500 bg-navy-500" : "border-neutral-300"}`}
                    style={{ minHeight: 40, justifyContent: "center" }}
                  >
                    <Text className={`text-xs font-medium ${kind === "sale" ? "text-white" : "text-neutral-700"}`}>Sale</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setKindChoices((prev) => ({ ...prev, [line.id]: "hire" }))}
                    className={`flex-1 items-center rounded-md border py-xs ${kind === "hire" ? "border-navy-500 bg-navy-500" : "border-neutral-300"}`}
                    style={{ minHeight: 40, justifyContent: "center" }}
                  >
                    <Text className={`text-xs font-medium ${kind === "hire" ? "text-white" : "text-neutral-700"}`}>Hire</Text>
                  </Pressable>
                </View>
              ) : !sellable && !hireable ? (
                <Text className="mt-xs text-xs text-danger-fg">Not priced for sale or hire — check the catalogue.</Text>
              ) : null}
            </View>
          ))}
        </View>
      )}

      <View className="mt-lg flex-row gap-sm">
        <Pressable
          onPress={() => (confirmingCancel ? void handleCancel() : setConfirmingCancel(true))}
          disabled={cancelling}
          className={`flex-1 items-center rounded-md border py-sm disabled:opacity-40 ${confirmingCancel ? "border-danger-fg bg-danger-bg" : "border-neutral-300"}`}
          style={{ minHeight: tapTarget.pos, justifyContent: "center" }}
        >
          <Text className="text-sm font-medium text-danger-fg">
            {cancelling ? "Cancelling..." : confirmingCancel ? "Tap again to confirm" : "Cancel reservation"}
          </Text>
        </Pressable>
        <Pressable
          onPress={handleCollect}
          disabled={!canCollect}
          className="flex-1 items-center rounded-md bg-success-fg py-sm disabled:opacity-40"
          style={{ minHeight: tapTarget.pos, justifyContent: "center" }}
        >
          <Text className="text-sm font-medium text-white">Collect now</Text>
        </Pressable>
      </View>
    </FormScreen>
  );
}
