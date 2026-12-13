import { useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { tapTarget } from "@sammys/ui/tokens";
import { MoneyError, formatZar, parseZarToCents } from "@sammys/core";

/**
 * Shift open is a hard gate in front of selling (BRIEF §1.1.1: "core, not a
 * nice-to-have" — without a declared float there is nothing to reconcile the
 * drawer against at close). No default float is offered; a manager types the
 * real amount in the drawer right now.
 */
export function OpenShiftScreen({ onOpen }: { readonly onOpen: (floatCents: number) => Promise<void> }) {
  const [floatInput, setFloatInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Synchronous re-entrancy guard. `disabled={submitting}` is React state and is not
  // visible within the same tick, so two fast taps both pass it — which on a
  // money path means the write happens twice. A ref flips immediately.
  const inFlight = useRef(false);

  async function handleOpen() {
    setError(null);
    let floatCents: number;
    try {
      floatCents = parseZarToCents(floatInput || "0");
    } catch (err) {
      setError(err instanceof MoneyError ? err.message : "Enter a valid rand amount");
      return;
    }
    if (floatCents < 0) {
      setError("The float can't be negative");
      return;
    }
    if (inFlight.current) return;
    inFlight.current = true;
    setSubmitting(true);
    try {
      await onOpen(floatCents);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open the shift");
    } finally {
      setSubmitting(false);
      inFlight.current = false;
    }
  }

  return (
    <View className="flex-1 items-center justify-center bg-neutral-50 p-lg">
      <View className="w-full max-w-sm rounded-lg bg-white p-xl">
        <Text className="text-lg font-semibold text-neutral-900">Open shift</Text>
        <Text className="mt-xs text-sm text-neutral-500">
          Count the float in the drawer and enter it below before ringing up any sales.
        </Text>

        <Text className="mt-lg text-sm font-medium text-neutral-700">Opening float</Text>
        <TextInput
          value={floatInput}
          onChangeText={setFloatInput}
          keyboardType="decimal-pad"
          placeholder="0.00"
          autoFocus
          className="mt-xs rounded-md border border-neutral-300 px-sm py-sm text-2xl"
        />
        {floatInput.length > 0 && !error && (
          <Text className="mt-xs text-xs text-neutral-500">
            {(() => {
              try {
                return formatZar(parseZarToCents(floatInput));
              } catch {
                return "";
              }
            })()}
          </Text>
        )}
        {error && <Text className="mt-xs text-sm text-danger-fg">{error}</Text>}

        <Pressable
          onPress={() => void handleOpen()}
          disabled={submitting || floatInput.length === 0}
          className="mt-lg items-center rounded-md bg-navy-500 py-sm active:bg-navy-600 disabled:opacity-60"
          style={{ minHeight: tapTarget.posPrimary, justifyContent: "center" }}
        >
          <Text className="text-base font-medium text-white">{submitting ? "Opening..." : "Open shift"}</Text>
        </Pressable>
      </View>
    </View>
  );
}
