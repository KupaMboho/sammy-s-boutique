import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { type DiscountInput, formatZar, parseZarToCents, resolveDiscountCents } from "@sammys/core";
import { tapTarget } from "@sammys/ui/tokens";
import { Modal } from "./Modal";

const PRESET_BP = [500, 1_000, 1_500, 2_000] as const;

/**
 * Where a manager enters an order-level discount, opened only after their PIN
 * has been accepted (OQ26: there is no cashier allowance and no set amount —
 * the manager decides case by case and types it themselves).
 */
export function DiscountModal({
  subtotalCents,
  onApply,
  onClose,
}: {
  readonly subtotalCents: number;
  readonly onApply: (input: DiscountInput, amountCents: number) => void;
  readonly onClose: () => void;
}) {
  const [amountInput, setAmountInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  function applyPercent(basisPoints: number) {
    const input: DiscountInput = { kind: "percent", basisPoints };
    onApply(input, resolveDiscountCents(input, subtotalCents));
  }

  function applyAmount() {
    setError(null);
    try {
      const amountCents = parseZarToCents(amountInput || "0");
      if (amountCents <= 0) {
        setError("Enter an amount greater than zero");
        return;
      }
      const input: DiscountInput = { kind: "amount", amountCents };
      onApply(input, resolveDiscountCents(input, subtotalCents));
    } catch {
      setError("Enter a valid rand amount");
    }
  }

  return (
    <Modal title="Take an amount off" onClose={onClose}>
      <Text className="text-sm text-neutral-600">
        Any amount off this sale — a mark on the gown, goodwill, or rounding to what the customer has. It is
        recorded against your approval with the reason you gave.
      </Text>
      <Text className="mt-sm text-sm text-neutral-600">
        Applied to the whole order and split across the lines. Cart total is {formatZar(subtotalCents)}.
      </Text>

      <Text className="mt-lg text-sm font-medium text-neutral-700">Percentage</Text>
      <View className="mt-xs flex-row flex-wrap gap-sm">
        {PRESET_BP.map((bp) => (
          <Pressable
            key={bp}
            onPress={() => applyPercent(bp)}
            className="items-center rounded-md bg-neutral-100 px-md active:bg-neutral-200"
            style={{ minHeight: tapTarget.pos, justifyContent: "center" }}
          >
            <Text className="text-base font-medium text-neutral-800">{bp / 100}%</Text>
            <Text className="text-xs text-neutral-500">
              {formatZar(resolveDiscountCents({ kind: "percent", basisPoints: bp }, subtotalCents))}
            </Text>
          </Pressable>
        ))}
      </View>

      <Text className="mt-lg text-sm font-medium text-neutral-700">Or an amount off</Text>
      <View className="mt-xs flex-row items-center gap-sm">
        <TextInput
          value={amountInput}
          onChangeText={setAmountInput}
          placeholder="0.00"
          keyboardType="decimal-pad"
          className="flex-1 rounded-md border border-neutral-300 px-sm text-base"
          style={{ minHeight: tapTarget.web }}
        />
        <Pressable
          onPress={applyAmount}
          className="items-center rounded-md bg-navy-500 px-lg active:bg-navy-600"
          style={{ minHeight: tapTarget.web, justifyContent: "center" }}
        >
          <Text className="text-sm font-medium text-white">Apply</Text>
        </Pressable>
      </View>

      {error && <Text className="mt-xs text-sm text-danger-fg">{error}</Text>}
    </Modal>
  );
}
