import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { tapTarget } from "@sammys/ui/tokens";
import { formatZar, parseZarToCents } from "@sammys/core";
import { Modal } from "./Modal";

/**
 * Money the catalogue does not sell: alterations, a courier top-up, a
 * replacement tassel that is not stocked.
 *
 * Until now the only way to take it was to ring up an unrelated product and
 * override the price, which reports the money as a sale of a gown that never
 * left the shelf and takes it off the shelf in the process.
 *
 * Deliberately cannot go negative. Handing money back is a refund — it has an
 * original receipt behind it, it puts stock back, and it is approved as its own
 * event. A negative line here would be all of that with none of the record.
 */
export function OtherChargeModal({
  onAdd,
  onClose,
  reason,
}: {
  readonly onAdd: (input: { amountCents: number; description: string }) => void;
  readonly onClose: () => void;
  /** Captured on the approval that got here — shown so it is not typed twice. */
  readonly reason: string;
}) {
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState(reason);
  const [error, setError] = useState<string | null>(null);

  function submit() {
    const label = description.trim();
    if (label === "") {
      setError("Say what the charge is for — it prints on the receipt.");
      return;
    }
    let cents: number;
    try {
      cents = parseZarToCents(amount);
    } catch {
      setError("Write the amount as 50.00.");
      return;
    }
    if (cents <= 0) {
      setError("The amount must be more than zero. To give money back, use Refund.");
      return;
    }
    onAdd({ amountCents: cents, description: label });
  }

  const preview = (() => {
    try {
      const cents = parseZarToCents(amount);
      return cents > 0 ? formatZar(cents) : null;
    } catch {
      return null;
    }
  })();

  return (
    <Modal title="Other charge" onClose={onClose}>
      <Text className="text-sm text-neutral-600">
        For something the catalogue does not sell. It is added to this sale, prints on the receipt, and moves
        no stock.
      </Text>

      <Text className="mt-lg text-sm font-medium text-neutral-700">What is it for?</Text>
      <TextInput
        value={description}
        onChangeText={(text) => {
          setDescription(text);
          setError(null);
        }}
        placeholder="e.g. Alterations — take up sleeves"
        autoFocus
        className="mt-xs rounded-md border border-neutral-300 px-sm py-sm text-base"
        style={{ minHeight: tapTarget.web }}
      />

      <Text className="mt-md text-sm font-medium text-neutral-700">Amount (R)</Text>
      <TextInput
        value={amount}
        onChangeText={(text) => {
          setAmount(text);
          setError(null);
        }}
        keyboardType="decimal-pad"
        placeholder="50.00"
        className="mt-xs rounded-md border border-neutral-300 px-sm py-sm text-base"
        style={{ minHeight: tapTarget.web }}
      />
      {preview !== null && <Text className="mt-xs text-xs text-neutral-500">Adds {preview} to the total.</Text>}

      {error !== null && <Text className="mt-md text-sm text-danger-fg">{error}</Text>}

      <View className="mt-lg flex-row justify-end gap-sm">
        <Pressable onPress={onClose} className="rounded-md px-md py-sm" style={{ minHeight: 48, justifyContent: "center" }}>
          <Text className="text-sm text-neutral-600">Cancel</Text>
        </Pressable>
        <Pressable
          onPress={submit}
          className="rounded-md bg-navy-500 px-md py-sm active:bg-navy-600"
          style={{ minHeight: 48, justifyContent: "center" }}
        >
          <Text className="text-sm font-medium text-white">Add charge</Text>
        </Pressable>
      </View>
    </Modal>
  );
}
