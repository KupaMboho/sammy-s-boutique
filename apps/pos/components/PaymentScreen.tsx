import { useState } from "react";
import { useSubmitGuard } from "../lib/useSubmitGuard";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { space, tapTarget } from "@sammys/ui/tokens";
import {
  type TenderInput,
  computeCashChange,
  formatZar,
  parseZarToCents,
  quickCashOptions,
  validateTender,
} from "@sammys/core";

const METHODS: { key: TenderInput["method"]; label: string }[] = [
  { key: "cash", label: "Cash" },
  { key: "card", label: "Card" },
  { key: "eft", label: "EFT" },
];

export interface PaymentLine {
  readonly description: string;
  readonly qty: number;
  readonly lineTotalCents: number;
}

/**
 * The payment step of checkout. Content only — CheckoutWorkspace owns the
 * screen shell, the step header and back navigation, so this renders inside
 * whatever step chrome the workspace provides rather than being its own
 * floating dialog. "Payment" rather than POS jargon ("tender") throughout.
 *
 * Split payment isn't a special mode — payments accumulate as a list until
 * they cover the total (packages/core's validateTender just sums them), so
 * "cash + card" falls out of the same flow as a single payment.
 */
export function PaymentStep({
  lines,
  subtotalCents,
  taxCents,
  depositCents,
  totalCents,
  onComplete,
}: {
  readonly lines: readonly PaymentLine[];
  readonly subtotalCents: number;
  readonly taxCents: number;
  readonly depositCents: number;
  readonly totalCents: number;
  readonly onComplete: (payments: readonly TenderInput[]) => Promise<void>;
}) {
  const [payments, setPayments] = useState<TenderInput[]>([]);
  const [method, setMethod] = useState<TenderInput["method"]>("cash");
  const [amountInput, setAmountInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Completing a sale is the one action that must never run twice: two taps in
  // the same tick would commit two transactions with different ids.
  const { busy: submitting, run: runSubmit } = useSubmitGuard();

  const paidCents = payments.reduce((sum, payment) => sum + payment.amountCents, 0);
  const dueCents = Math.max(0, totalCents - paidCents);
  const validation = validateTender(totalCents, payments);

  /**
   * Registers a payment against the amount due. It never completes the sale on
   * its own — "Complete sale" below is always the confirming action, so the
   * cashier can see what was taken (and the change owed) before anything is
   * committed. Split payments just call this more than once.
   */
  function settle(paymentMethod: TenderInput["method"], amountCents: number, tenderedCents?: number) {
    if (amountCents <= 0) return;
    // Functional update, so two taps in one tick both register rather than one
    // clobbering the other. Over-tapping can only overpay, which validateTender
    // catches and the cashier undoes with Remove — it can't commit anything.
    setPayments((prev) => [...prev, { method: paymentMethod, amountCents, tenderedCents }]);
    setAmountInput("");
    setError(null);
  }

  function removePayment(index: number) {
    setPayments((prev) => prev.filter((_unused, i) => i !== index));
  }

  function handleManualAdd() {
    setError(null);
    try {
      const amount = parseZarToCents(amountInput || "0");
      // For cash the figure typed is what the customer handed over, so the
      // payment settles at most what's due and the rest comes back as change.
      if (method === "cash") {
        settle(method, Math.min(amount, dueCents), amount);
      } else {
        settle(method, Math.min(amount, dueCents));
      }
    } catch {
      setError("Enter a valid rand amount");
    }
  }

  async function handleComplete() {
    if (validation.kind !== "ok") return;
    setError(null);
    await runSubmit(async () => {
      try {
        await onComplete(payments);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not complete the sale");
      }
    });
  }

  const totalChangeCents = payments
    .filter((p): p is TenderInput & { tenderedCents: number } => p.method === "cash" && Boolean(p.tenderedCents))
    .reduce((sum, p) => sum + computeCashChange(p.amountCents, p.tenderedCents), 0);

  return (
    <>
      <ScrollView className="flex-1" contentContainerStyle={{ padding: space.md }}>
          <View className="rounded-lg bg-white p-md">
            {lines.map((line, index) => (
              <View key={index} className="flex-row justify-between py-xs">
                <Text className="flex-1 pr-sm text-sm text-neutral-700" numberOfLines={1}>
                  {line.qty > 1 ? `${line.qty} × ` : ""}
                  {line.description}
                </Text>
                <Text className="text-sm text-neutral-900">{formatZar(line.lineTotalCents)}</Text>
              </View>
            ))}
            <View className="mt-xs flex-row justify-between border-t border-neutral-100 pt-xs">
              <Text className="text-sm text-neutral-600">Subtotal</Text>
              <Text className="text-sm text-neutral-900">{formatZar(subtotalCents)}</Text>
            </View>
            {taxCents > 0 && (
              <View className="flex-row justify-between">
                <Text className="text-sm text-neutral-600">Tax</Text>
                <Text className="text-sm text-neutral-900">{formatZar(taxCents)}</Text>
              </View>
            )}
            {depositCents > 0 && (
              <View className="flex-row justify-between">
                <Text className="text-sm text-neutral-600">Deposit</Text>
                <Text className="text-sm text-neutral-900">{formatZar(depositCents)}</Text>
              </View>
            )}
          </View>

          <View className="mt-md items-center rounded-lg bg-white p-lg">
            <Text className="text-5xl font-bold text-neutral-900">{formatZar(dueCents)}</Text>
            <Text className="text-sm text-neutral-500">
              {dueCents === 0 ? "Paid in full" : `due of ${formatZar(totalCents)}`}
            </Text>
          </View>

          {payments.length > 0 && (
            <View className="mt-md gap-xs">
              {payments.map((payment, index) => (
                <View key={index} className="flex-row items-center justify-between rounded-md bg-white px-sm py-xs">
                  <Text className="text-sm capitalize text-neutral-700">
                    {payment.method}
                    {payment.tenderedCents && payment.tenderedCents > payment.amountCents
                      ? ` · ${formatZar(payment.tenderedCents)} given`
                      : ""}
                  </Text>
                  <View className="flex-row items-center gap-sm">
                    <Text className="text-sm text-neutral-900">{formatZar(payment.amountCents)}</Text>
                    <Pressable
                      onPress={() => removePayment(index)}
                      disabled={submitting}
                      style={{ minWidth: tapTarget.web, minHeight: tapTarget.web, alignItems: "center", justifyContent: "center" }}
                    >
                      <Text className="text-xs text-danger-fg">Remove</Text>
                    </Pressable>
                  </View>
                </View>
              ))}
            </View>
          )}

          {dueCents > 0 && (
            <>
              <View className="mt-lg flex-row gap-sm">
                {METHODS.map((m) => (
                  <Pressable
                    key={m.key}
                    disabled={submitting}
                    onPress={() => setMethod(m.key)}
                    className={`flex-1 items-center rounded-md py-sm ${method === m.key ? "bg-navy-500" : "bg-white"}`}
                    style={{ minHeight: tapTarget.pos, justifyContent: "center" }}
                  >
                    <Text className={`text-sm font-medium ${method === m.key ? "text-white" : "text-neutral-700"}`}>
                      {m.label}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Pressable
                onPress={() => settle(method, dueCents, method === "cash" ? dueCents : undefined)}
                disabled={submitting}
                className="mt-md items-center rounded-md bg-navy-500 active:bg-navy-600 disabled:opacity-40"
                style={{ minHeight: tapTarget.pos, justifyContent: "center" }}
              >
                <Text className="text-base font-medium text-white">
                  {method === "cash" ? `Exact cash ${formatZar(dueCents)}` : `Charge ${formatZar(dueCents)} to ${method}`}
                </Text>
              </Pressable>

              {method === "cash" && (
                <View className="mt-md flex-row flex-wrap gap-sm">
                  {quickCashOptions(dueCents).map((amount) => (
                    <Pressable
                      key={amount}
                      disabled={submitting}
                      onPress={() => settle("cash", Math.min(amount, dueCents), amount)}
                      className="items-center rounded-md bg-navy-50 px-md py-sm active:bg-navy-100"
                      style={{ minHeight: tapTarget.pos, justifyContent: "center" }}
                    >
                      <Text className="text-base font-medium text-navy-700">{formatZar(amount)}</Text>
                    </Pressable>
                  ))}
                </View>
              )}

              <View className="mt-md flex-row items-center gap-sm">
                <TextInput
                  value={amountInput}
                  onChangeText={setAmountInput}
                  placeholder={method === "cash" ? "Cash received" : "Amount"}
                  keyboardType="decimal-pad"
                  className="flex-1 rounded-md border border-neutral-300 bg-white px-sm py-sm"
                />
                <Pressable
                  onPress={handleManualAdd}
                  disabled={submitting}
                  className="items-center rounded-md bg-neutral-800 px-md py-sm disabled:opacity-40"
                  style={{ minHeight: tapTarget.web, justifyContent: "center" }}
                >
                  <Text className="text-sm font-medium text-white">Add</Text>
                </Pressable>
              </View>
            </>
          )}

          {validation.kind === "ok" && totalChangeCents > 0 && (
            <Text className="mt-md text-center text-2xl font-bold text-success-fg">
              Change: {formatZar(totalChangeCents)}
            </Text>
          )}

          {error && <Text className="mt-md text-sm text-danger-fg">{error}</Text>}
        </ScrollView>

      <View className="border-t border-neutral-200 bg-white p-md">
        <Pressable
          onPress={() => void handleComplete()}
          disabled={validation.kind !== "ok" || submitting}
          className="items-center rounded-md bg-success-fg py-md disabled:opacity-40"
          style={{ minHeight: tapTarget.posPrimary, justifyContent: "center" }}
        >
          <Text className="text-lg font-semibold text-white">
            {submitting ? "Completing..." : "Complete sale"}
          </Text>
        </Pressable>
      </View>
    </>
  );
}
