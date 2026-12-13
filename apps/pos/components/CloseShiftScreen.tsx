import { useRef, useState } from "react";
import { Pressable, Text, TextInput } from "react-native";
import { tapTarget } from "@sammys/ui/tokens";
import { MoneyError, type ShiftVariance, formatZar, parseZarToCents } from "@sammys/core";
import { FormScreen } from "./ListScreen";

/**
 * Blind count (BRIEF §7.1): the cashier counts and submits *before* seeing what
 * the system expects — this component enforces that ordering itself (not just
 * the math in useShift.closeShift), by only revealing the variance after the
 * count has actually been submitted.
 */
export function CloseShiftScreen({
  onClose,
  onCancel,
}: {
  readonly onClose: (countedCents: number) => Promise<ShiftVariance>;
  readonly onCancel: () => void;
}) {
  const [countInput, setCountInput] = useState("");
  const [result, setResult] = useState<ShiftVariance | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Synchronous re-entrancy guard. `disabled={submitting}` is React state and is not
  // visible within the same tick, so two fast taps both pass it — which on a
  // money path means the write happens twice. A ref flips immediately.
  const inFlight = useRef(false);

  async function handleSubmitCount() {
    setError(null);
    let countedCents: number;
    try {
      countedCents = parseZarToCents(countInput || "0");
    } catch (err) {
      setError(err instanceof MoneyError ? err.message : "Enter a valid rand amount");
      return;
    }
    if (countedCents < 0) {
      setError("The counted amount can't be negative");
      return;
    }
    if (inFlight.current) return;
    inFlight.current = true;
    setSubmitting(true);
    try {
      const variance = await onClose(countedCents);
      setResult(variance);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not close the shift");
    } finally {
      setSubmitting(false);
      inFlight.current = false;
    }
  }

  if (result) {
    const isShort = result.varianceCents < 0;
    const isOver = result.varianceCents > 0;
    return (
      <FormScreen title="Shift closed" onClose={onCancel}>
        <Text className="text-center text-sm text-neutral-500">Expected</Text>
        <Text className="text-center text-2xl font-semibold text-neutral-900">
          {formatZar(result.expectedCents)}
        </Text>
        <Text className="mt-md text-center text-sm text-neutral-500">Counted</Text>
        <Text className="text-center text-2xl font-semibold text-neutral-900">
          {formatZar(result.countedCents)}
        </Text>
        <Text
          className={`mt-lg text-center text-3xl font-bold ${
            isShort ? "text-danger-fg" : isOver ? "text-warning-fg" : "text-success-fg"
          }`}
        >
          {result.varianceCents === 0
            ? "Exact"
            : `${isShort ? "Short" : "Over"} ${formatZar(Math.abs(result.varianceCents))}`}
        </Text>
        <Pressable
          onPress={onCancel}
          className="mt-lg items-center rounded-md bg-navy-500 py-md active:bg-navy-600"
          style={{ minHeight: tapTarget.pos, justifyContent: "center" }}
        >
          <Text className="text-base font-medium text-white">Done</Text>
        </Pressable>
      </FormScreen>
    );
  }

  return (
    <FormScreen title="Close shift — count the drawer" onClose={onCancel}>
      <Text className="text-sm text-neutral-500">
        Count every note and coin in the drawer before continuing. The expected amount is not shown
        until after you submit your count.
      </Text>
      <Text className="mt-lg text-sm font-medium text-neutral-700">Counted cash</Text>
      <TextInput
        value={countInput}
        onChangeText={setCountInput}
        keyboardType="decimal-pad"
        placeholder="0.00"
        autoFocus
        className="mt-xs rounded-md border border-neutral-300 px-sm py-sm text-2xl"
      />
      {error && <Text className="mt-xs text-sm text-danger-fg">{error}</Text>}

      <Pressable
        onPress={() => void handleSubmitCount()}
        disabled={submitting || countInput.length === 0}
        className="mt-lg items-center rounded-md bg-navy-500 py-md active:bg-navy-600 disabled:opacity-60"
        style={{ minHeight: tapTarget.posPrimary, justifyContent: "center" }}
      >
        <Text className="text-base font-medium text-white">{submitting ? "Closing..." : "Submit count"}</Text>
      </Pressable>
    </FormScreen>
  );
}
