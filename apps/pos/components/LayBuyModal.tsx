import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { formatZar, parseZarToCents } from "@sammys/core";
import { space, tapTarget } from "@sammys/ui/tokens";
import { FormScreen } from "./ListScreen";
import { EmptyState } from "./ListScreen";
import { CustomerPickerModal, type SelectedCustomer } from "./CustomerPickerModal";
import { useLayBuyPolicy } from "../lib/layBuy/useLayBuyPolicy";
import { startLayBuy, type LayBuyLineInput } from "../lib/layBuy/layBuy";

function addDays(from: Date, days: number): Date {
  const next = new Date(from);
  next.setDate(next.getDate() + days);
  return next;
}

function displayDate(date: Date): string {
  return date.toLocaleDateString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/**
 * Starting a lay-buy from what is already in the cart.
 *
 * The customer has chosen the gowns and cannot pay for them today. The shop
 * puts them aside, they pay it off, and they collect when it is settled.
 *
 * A customer is required, unlike a sale. A walk-in lay-buy is a gown held for
 * nobody: there is no way to find it again, and no way to tell the person
 * standing in front of you in six weeks that it is theirs.
 */
export function LayBuyModal({
  storeId,
  deviceId,
  staffId,
  shiftId,
  lines,
  subtotalCents,
  onDone,
  onClose,
}: {
  readonly storeId: string;
  readonly deviceId: string;
  readonly staffId: string;
  readonly shiftId: string | null;
  readonly lines: readonly LayBuyLineInput[];
  readonly subtotalCents: number;
  readonly onDone: (result: {
    reference: string;
    balanceCents: number;
    collectBy: Date;
    /** What the customer handed over today, for the payment slip. Zero is a
        real answer: a lay-buy can be opened without a deposit. */
    paidTodayCents: number;
    method: "cash" | "card" | "eft";
    totalCents: number;
    customerName: string;
  }) => void;
  readonly onClose: () => void;
}) {
  const { policy, loading } = useLayBuyPolicy();
  const [customer, setCustomer] = useState<SelectedCustomer | null>(null);
  const [pickingCustomer, setPickingCustomer] = useState(false);
  const [deposit, setDeposit] = useState("");
  const [method, setMethod] = useState<"cash" | "card" | "eft">("cash");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const collectBy = policy ? addDays(new Date(), policy.term_days) : null;
  const depositCents = (() => {
    try {
      return deposit.trim() === "" ? 0 : parseZarToCents(deposit);
    } catch {
      return null;
    }
  })();
  const balanceCents = depositCents === null ? subtotalCents : subtotalCents - depositCents;

  async function confirm(): Promise<void> {
    if (!policy || !collectBy || !customer) return;
    if (depositCents === null) {
      setError("Write the deposit as 500.00.");
      return;
    }
    if (depositCents > subtotalCents) {
      setError("That is more than the lay-buy comes to.");
      return;
    }
    if (policy.minimum_deposit_cents !== null && depositCents < policy.minimum_deposit_cents) {
      setError(`This branch asks for at least ${formatZar(policy.minimum_deposit_cents)} to start a lay-buy.`);
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const result = await startLayBuy({
        storeId,
        deviceId,
        staffId,
        shiftId,
        customerId: customer.id,
        institutionId: customer.institutionId ?? null,
        lines,
        collectBy: collectBy.toISOString().slice(0, 10),
        discountCents: 0,
        initialPayment: depositCents > 0 ? { amountCents: depositCents, method } : null,
      });
      onDone({
        reference: result.reference,
        balanceCents: result.balanceCents,
        collectBy,
        paidTodayCents: result.paidCents,
        method,
        totalCents: result.totalCents,
        customerName: customer.fullName,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start this lay-buy");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <FormScreen title="Lay-buy" onClose={onClose}>
        <Text className="text-sm text-neutral-500">Loading...</Text>
      </FormScreen>
    );
  }

  // Blocked rather than guessed. The term is a promise about a date and the
  // minimum deposit is money; neither is ours to invent (Hard Rule 2).
  if (!policy) {
    return (
      <FormScreen title="Lay-buy" onClose={onClose}>
        <EmptyState
          title="Lay-buy terms not set for this branch"
          body="A manager needs to set how long a customer has to pay, in the admin portal, before this counter can start a lay-buy."
        />
      </FormScreen>
    );
  }

  return (
    <>
      <FormScreen
        title="Lay-buy"
        subtitle={`${lines.length} item${lines.length === 1 ? "" : "s"} · ${formatZar(subtotalCents)}`}
        onClose={onClose}
        footer={
          <Pressable
            onPress={() => void confirm()}
            disabled={saving || customer === null}
            className="items-center justify-center rounded-md bg-navy-500 py-md active:bg-navy-600 disabled:opacity-40"
            style={{ minHeight: tapTarget.posPrimary }}
          >
            <Text className="text-lg font-semibold text-white">
              {saving ? "Starting..." : customer === null ? "Choose a customer first" : "Start lay-buy"}
            </Text>
          </Pressable>
        }
      >
        <Text className="text-sm text-neutral-600">
          The stock is held for this customer and comes off what the shop can sell. They collect it once the
          balance is settled.
        </Text>

        <Text className="mt-lg text-sm font-medium text-neutral-700">Customer</Text>
        <Pressable
          onPress={() => setPickingCustomer(true)}
          className="mt-xs justify-center rounded-md border border-neutral-200 px-md py-sm active:bg-neutral-50"
          style={{ minHeight: tapTarget.pos }}
        >
          {customer ? (
            <>
              <Text className="text-sm font-medium text-neutral-900">{customer.fullName}</Text>
              <Text className="text-xs text-neutral-500">{customer.phone} · tap to change</Text>
            </>
          ) : (
            <Text className="text-sm text-navy-500">Find or add the customer</Text>
          )}
        </Pressable>

        <Text className="mt-lg text-sm font-medium text-neutral-700">Paying today (optional)</Text>
        <TextInput
          value={deposit}
          onChangeText={(value) => {
            setDeposit(value);
            setError(null);
          }}
          keyboardType="decimal-pad"
          placeholder="0.00"
          accessibilityLabel="Amount paid today"
          className="mt-xs rounded-md border border-neutral-300 px-md py-sm text-lg text-neutral-900"
          style={{ minHeight: tapTarget.pos }}
        />
        {policy.minimum_deposit_cents === null && (
          <Text className="mt-xs text-xs text-neutral-500">
            This branch has no minimum — they can start with nothing down.
          </Text>
        )}

        {depositCents !== null && depositCents > 0 && (
          <View className="mt-sm flex-row flex-wrap gap-sm">
            {(["cash", "card", "eft"] as const).map((m) => (
              <Pressable
                key={m}
                onPress={() => setMethod(m)}
                className={`items-center justify-center rounded-md border px-md ${
                  method === m ? "border-navy-500 bg-navy-500" : "border-neutral-300"
                }`}
                style={{ minHeight: tapTarget.web }}
              >
                <Text className={`text-sm font-medium capitalize ${method === m ? "text-white" : "text-neutral-700"}`}>
                  {m}
                </Text>
              </Pressable>
            ))}
          </View>
        )}

        <View className="mt-xl rounded-md border border-neutral-200 bg-white p-md">
          <View className="flex-row justify-between py-xs">
            <Text className="text-sm text-neutral-600">Lay-buy total</Text>
            <Text className="text-sm text-neutral-900">{formatZar(subtotalCents)}</Text>
          </View>
          <View className="flex-row justify-between py-xs">
            <Text className="text-sm text-neutral-600">Paying today</Text>
            <Text className="text-sm text-neutral-900">{formatZar(depositCents ?? 0)}</Text>
          </View>
          <View className="mt-sm flex-row justify-between border-t border-neutral-100 pt-sm">
            <Text className="text-base font-semibold text-neutral-900">Balance to pay</Text>
            <Text className="text-lg font-bold text-neutral-900">{formatZar(Math.max(0, balanceCents))}</Text>
          </View>
          <Text className="mt-sm text-xs text-neutral-500">
            To be settled by {collectBy ? displayDate(collectBy) : "—"} ({policy.term_days} days).
          </Text>
        </View>

        {error !== null && <Text style={{ marginTop: space.md }} className="text-sm text-danger-fg">{error}</Text>}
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
