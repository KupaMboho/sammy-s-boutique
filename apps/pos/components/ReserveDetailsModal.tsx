import { useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { tapTarget } from "@sammys/ui/tokens";
import { createReservation } from "../lib/reservations/createReservation";
import { CustomerPickerModal, type SelectedCustomer } from "./CustomerPickerModal";
import { FormScreen } from "./ListScreen";

interface ReserveCartLine {
  readonly variantId: string;
  readonly qty: number;
  readonly description: string;
}

function toDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function formatDisplayDate(date: Date): string {
  return date.toLocaleDateString("en-ZA", { timeZone: "Africa/Johannesburg", day: "2-digit", month: "short", year: "numeric" });
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

/** Reservations hold stock, not money — a hold is valid through the whole
 * expiry date in the shop's own timezone, not just until midnight UTC that
 * morning (South Africa has no DST, so a fixed +02:00 offset is safe
 * year-round). */
function endOfDaySast(date: Date): string {
  return `${toDateOnly(date)}T23:59:59+02:00`;
}

/** Collapses cart lines down to one row per variant — a reservation doesn't
 * care whether the cashier tagged an item sale or hire, only how many. */
function toReservationLines(cartLines: readonly ReserveCartLine[]): readonly ReserveCartLine[] {
  const byVariant = new Map<string, ReserveCartLine>();
  for (const line of cartLines) {
    const existing = byVariant.get(line.variantId);
    byVariant.set(line.variantId, existing ? { ...existing, qty: existing.qty + line.qty } : line);
  }
  return [...byVariant.values()];
}

export function ReserveDetailsModal({
  storeId,
  deviceId,
  staffId,
  cartLines,
  onClose,
  onDone,
}: {
  readonly storeId: string;
  readonly deviceId: string;
  readonly staffId: string;
  readonly cartLines: readonly ReserveCartLine[];
  readonly onClose: () => void;
  readonly onDone: () => void;
}) {
  const [customer, setCustomer] = useState<SelectedCustomer | null>(null);
  const [pickingCustomer, setPickingCustomer] = useState(false);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const [collectionDate, setCollectionDate] = useState(() => addDays(today, 7));
  const [expiresAt, setExpiresAt] = useState(() => addDays(today, 7));
  const [saving, setSaving] = useState(false);
  // Synchronous re-entrancy guard. `disabled={saving}` is React state and is not
  // visible within the same tick, so two fast taps both pass it — which on a
  // money path means the write happens twice. A ref flips immediately.
  const inFlight = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);

  const lines = toReservationLines(cartLines);
  const canConfirm = customer !== null && !saving;

  function setCollection(next: Date) {
    setCollectionDate(next);
    if (toDateOnly(expiresAt) < toDateOnly(next)) setExpiresAt(next);
  }

  async function handleConfirm() {
    if (!customer) return;
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setError(null);
    try {
      await createReservation({
        storeId,
        deviceId,
        staffId,
        customerId: customer.id,
        collectionDate: toDateOnly(collectionDate),
        expiresAt: endOfDaySast(expiresAt),
        lines: lines.map((line) => ({ variantId: line.variantId, qty: line.qty })),
      });
      setConfirmed(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save this reservation");
    } finally {
      setSaving(false);
      inFlight.current = false;
    }
  }

  if (confirmed) {
    return (
      <FormScreen title="Reservation confirmed" onClose={onDone}>
        <Text className="text-center text-3xl font-bold text-success-fg">Reserved</Text>
        <Text className="mt-xs text-center text-sm text-neutral-500">{customer?.fullName}</Text>
        <View className="mt-lg gap-xs">
          {lines.map((line) => (
            <View key={line.variantId} className="flex-row justify-between border-b border-neutral-50 py-xs">
              <Text className="text-sm text-neutral-900">{line.description}</Text>
              <Text className="text-sm text-neutral-600">× {line.qty}</Text>
            </View>
          ))}
        </View>
        <Text className="mt-md text-sm text-neutral-600">Collect by {formatDisplayDate(collectionDate)}</Text>
        <Pressable
          onPress={onDone}
          className="mt-lg items-center rounded-md bg-navy-500 py-md active:bg-navy-600"
          style={{ minHeight: tapTarget.posPrimary, justifyContent: "center" }}
        >
          <Text className="text-lg font-semibold text-white">Done — new sale</Text>
        </Pressable>
      </FormScreen>
    );
  }

  return (
    <>
      <FormScreen title="Reserve for later" onClose={onClose}>
        <Text className="text-sm font-medium text-neutral-700">Customer</Text>
        {customer ? (
          <Pressable
            onPress={() => setPickingCustomer(true)}
            className="mt-xs rounded-md border border-neutral-200 px-md py-sm active:bg-neutral-50"
            style={{ minHeight: tapTarget.pos, justifyContent: "center" }}
          >
            <Text className="text-sm font-medium text-neutral-900">{customer.fullName}</Text>
            <Text className="text-xs text-neutral-500">{customer.phone} · tap to change</Text>
          </Pressable>
        ) : (
          <Pressable
            onPress={() => setPickingCustomer(true)}
            className="mt-xs items-center rounded-md bg-navy-500 py-sm active:bg-navy-600"
            style={{ minHeight: tapTarget.pos, justifyContent: "center" }}
          >
            <Text className="text-base font-medium text-white">Find or add customer</Text>
          </Pressable>
        )}

        <Text className="mt-lg text-sm font-medium text-neutral-700">Collection date</Text>
        <View className="mt-xs flex-row items-center gap-sm">
          <Pressable
            onPress={() => setCollection(addDays(collectionDate, -1))}
            disabled={toDateOnly(collectionDate) <= toDateOnly(today)}
            className="rounded-md bg-neutral-100 px-md py-sm active:bg-neutral-200 disabled:opacity-40"
            style={{ minHeight: tapTarget.web, justifyContent: "center" }}
          >
            <Text className="text-base font-medium text-neutral-700">−1 day</Text>
          </Pressable>
          <Text className="flex-1 text-center text-base font-semibold text-neutral-900">
            {formatDisplayDate(collectionDate)}
          </Text>
          <Pressable
            onPress={() => setCollection(addDays(collectionDate, 1))}
            className="rounded-md bg-neutral-100 px-md py-sm active:bg-neutral-200"
            style={{ minHeight: tapTarget.web, justifyContent: "center" }}
          >
            <Text className="text-base font-medium text-neutral-700">+1 day</Text>
          </Pressable>
        </View>

        <Text className="mt-lg text-sm font-medium text-neutral-700">Hold released if not collected by</Text>
        <View className="mt-xs flex-row items-center gap-sm">
          <Pressable
            onPress={() => setExpiresAt(addDays(expiresAt, -1))}
            disabled={toDateOnly(expiresAt) <= toDateOnly(collectionDate)}
            className="rounded-md bg-neutral-100 px-md py-sm active:bg-neutral-200 disabled:opacity-40"
            style={{ minHeight: tapTarget.web, justifyContent: "center" }}
          >
            <Text className="text-base font-medium text-neutral-700">−1 day</Text>
          </Pressable>
          <Text className="flex-1 text-center text-base font-semibold text-neutral-900">
            {formatDisplayDate(expiresAt)}
          </Text>
          <Pressable
            onPress={() => setExpiresAt(addDays(expiresAt, 1))}
            className="rounded-md bg-neutral-100 px-md py-sm active:bg-neutral-200"
            style={{ minHeight: tapTarget.web, justifyContent: "center" }}
          >
            <Text className="text-base font-medium text-neutral-700">+1 day</Text>
          </Pressable>
        </View>

        <View className="mt-lg gap-xs border-t border-neutral-100 pt-md">
          {lines.map((line) => (
            <View key={line.variantId} className="flex-row justify-between">
              <Text className="text-sm text-neutral-700">{line.description}</Text>
              <Text className="text-sm text-neutral-500">× {line.qty}</Text>
            </View>
          ))}
        </View>

        {error && <Text className="mt-md text-sm text-danger-fg">{error}</Text>}

        <Pressable
          onPress={() => void handleConfirm()}
          disabled={!canConfirm}
          className="mt-lg items-center rounded-md bg-success-fg py-md disabled:opacity-40"
          style={{ minHeight: tapTarget.posPrimary, justifyContent: "center" }}
        >
          <Text className="text-lg font-semibold text-white">{saving ? "Saving..." : "Confirm reservation"}</Text>
        </Pressable>
      </FormScreen>

      {pickingCustomer && (
        <CustomerPickerModal
          storeId={storeId}
          onSelect={(selected) => {
            setCustomer(selected);
            setPickingCustomer(false);
          }}
          onClose={() => setPickingCustomer(false)}
        />
      )}
    </>
  );
}
