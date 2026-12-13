import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { tapTarget } from "@sammys/ui/tokens";
import { MIN_DELIVERY_FEE_CENTS, formatZar, parseZarToCents } from "@sammys/core";
import type { DeliveryProvider } from "../lib/orders/createOrder";
import { Modal } from "./Modal";

const PROVIDERS: { value: DeliveryProvider; label: string }[] = [
  { value: "courier_guy", label: "The Courier Guy" },
  { value: "pep_paxi", label: "Pep Paxi" },
  { value: "aramex", label: "Aramex" },
  { value: "own_delivery", label: "Own delivery" },
];

export interface DeliveryCapture {
  readonly feeCents: number;
  readonly provider: DeliveryProvider;
  /** Null when the customer is collecting, or the address is still to come. */
  readonly destinationAddress: string | null;
}

/**
 * Sending a purchase, taken at the till against the sale itself.
 *
 * Delivery used to require raising a "Courier delivery" order — the same
 * machinery as a custom manufacture — just to charge a fee and note an address
 * for a gown someone had already bought. At the counter that is ceremony, and
 * it left the money detached from the sale it belonged to.
 *
 * The fee goes on the sale as a line, so it lands in the takings and prints on
 * the receipt like anything else. The courier and the address ride alongside on
 * the delivery record, because money alone does not tell the shop where the
 * parcel is going.
 *
 * The address is optional on purpose: a customer may be collecting, or the
 * address may follow by WhatsApp. The fee and the courier are what has to be
 * right while money is changing hands.
 */
export function DeliveryModal({
  onAdd,
  onClose,
}: {
  readonly onAdd: (capture: DeliveryCapture) => void;
  readonly onClose: () => void;
}) {
  // Seeded with the floor rather than left blank: it is the common case, and a
  // cashier who types nothing gets a legal amount instead of an error.
  const [amount, setAmount] = useState((MIN_DELIVERY_FEE_CENTS / 100).toFixed(2));
  const [provider, setProvider] = useState<DeliveryProvider>("courier_guy");
  const [address, setAddress] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit(): void {
    let cents: number;
    try {
      cents = parseZarToCents(amount);
    } catch {
      setError("Write the amount as 110.00.");
      return;
    }
    // OQ13, confirmed by the owner, and the same floor the database enforces.
    // Refusing here rather than letting the row bounce on sync means the
    // cashier finds out while the customer is still at the counter.
    if (cents < MIN_DELIVERY_FEE_CENTS) {
      setError(`Delivery is at least ${formatZar(MIN_DELIVERY_FEE_CENTS)}.`);
      return;
    }
    onAdd({ feeCents: cents, provider, destinationAddress: address.trim() === "" ? null : address.trim() });
  }

  return (
    <Modal title="Delivery" onClose={onClose}>
      <Text className="text-sm text-neutral-600">
        Charged on this sale and printed on the receipt. The address is optional — leave it blank if the
        customer is collecting or it is still to come.
      </Text>

      <Text className="mt-lg text-sm font-medium text-neutral-700">Amount</Text>
      <TextInput
        value={amount}
        onChangeText={(value) => {
          setAmount(value);
          setError(null);
        }}
        keyboardType="decimal-pad"
        placeholder="110.00"
        accessibilityLabel="Delivery amount in rand"
        className="mt-xs rounded-md border border-neutral-300 px-md py-sm text-lg text-neutral-900"
        style={{ minHeight: tapTarget.pos }}
      />

      <Text className="mt-lg text-sm font-medium text-neutral-700">Courier</Text>
      <View className="mt-xs flex-row flex-wrap gap-sm">
        {PROVIDERS.map((option) => (
          <Pressable
            key={option.value}
            onPress={() => setProvider(option.value)}
            className={`items-center justify-center rounded-md border px-md ${
              provider === option.value ? "border-navy-500 bg-navy-500" : "border-neutral-300"
            }`}
            style={{ minHeight: tapTarget.web }}
          >
            <Text className={`text-sm font-medium ${provider === option.value ? "text-white" : "text-neutral-700"}`}>
              {option.label}
            </Text>
          </Pressable>
        ))}
      </View>

      <Text className="mt-lg text-sm font-medium text-neutral-700">Deliver to (optional)</Text>
      <TextInput
        value={address}
        onChangeText={setAddress}
        placeholder="Street, suburb, city"
        multiline
        accessibilityLabel="Delivery address"
        className="mt-xs rounded-md border border-neutral-300 px-md py-sm text-base text-neutral-900"
        style={{ minHeight: tapTarget.pos }}
      />

      {error !== null && <Text className="mt-md text-sm text-danger-fg">{error}</Text>}

      <Pressable
        onPress={submit}
        className="mt-xl items-center justify-center rounded-md bg-navy-500 py-md active:bg-navy-600"
        style={{ minHeight: tapTarget.posPrimary }}
      >
        <Text className="text-lg font-semibold text-white">Add delivery</Text>
      </Pressable>
    </Modal>
  );
}
