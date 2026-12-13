import { useCallback } from "react";
import { Pressable, Text, View } from "react-native";
import { formatZar, renderPaymentSlipEscPos } from "@sammys/core";
import { tapTarget } from "@sammys/ui/tokens";
import { FormScreen } from "./ListScreen";
import { PrintStatus, useAutoPrint } from "./AutoPrint";
import { buildReceiptStore } from "../lib/checkout/receiptStore";
import { useStore } from "../lib/useStore";

export interface LayBuyStartedResult {
  readonly reference: string;
  readonly balanceCents: number;
  readonly collectBy: Date;
  readonly paidTodayCents: number;
  readonly method: "cash" | "card" | "eft";
  readonly totalCents: number;
  readonly customerName: string;
}

/**
 * What the cashier reads back to the customer.
 *
 * The reference is how the lay-buy is found again when they come in to pay, so
 * it is the largest thing on the screen — a customer who loses it and cannot
 * remember their own phone number is a gown nobody can release.
 */
export function LayBuyStartedModal({
  result,
  cashierName,
  onDone,
}: {
  readonly result: LayBuyStartedResult;
  readonly cashierName: string;
  readonly onDone: () => void;
}) {
  const store = useStore();

  /**
   * A deposit is money handed over with nothing to carry home, so the slip is
   * the only proof the customer leaves with. Opening a lay-buy without one is
   * allowed, and then there is nothing to acknowledge — so nothing prints.
   */
  const print = useAutoPrint(
    `payment-${result.reference}`,
    `Payment slip ${result.reference}`,
    useCallback(
      (opts) =>
        renderPaymentSlipEscPos(
          {
            store: buildReceiptStore(store),
            reference: result.reference,
            occurredAt: new Date(),
            cashierName,
            customerName: result.customerName,
            method: result.method,
            amountCents: result.paidTodayCents,
            previouslyPaidCents: 0,
            orderTotalCents: result.totalCents,
            balanceCents: result.balanceCents,
            collectBy: result.collectBy,
          },
          opts,
        ),
      [store, result, cashierName],
    ),
    { enabled: result.paidTodayCents > 0 },
  );

  return (
    <FormScreen
      title="Lay-buy started"
      subtitle={result.reference}
      onClose={onDone}
      footer={
        <Pressable
          onPress={onDone}
          className="items-center justify-center rounded-md bg-navy-500 py-md active:bg-navy-600"
          style={{ minHeight: tapTarget.posPrimary }}
        >
          <Text className="text-lg font-semibold text-white">Done — new sale</Text>
        </Pressable>
      }
    >
      <Text className="text-center text-3xl font-bold text-success-fg">{result.reference}</Text>

      <View className="mt-lg rounded-md border border-neutral-200 bg-white p-md">
        <View className="flex-row justify-between py-xs">
          <Text className="text-sm text-neutral-600">Still to pay</Text>
          <Text className="text-lg font-bold text-neutral-900">{formatZar(result.balanceCents)}</Text>
        </View>
        <View className="flex-row justify-between border-t border-neutral-100 pt-sm">
          <Text className="text-sm text-neutral-600">By</Text>
          <Text className="text-sm font-medium text-neutral-900">
            {result.collectBy.toLocaleDateString("en-ZA", {
              timeZone: "Africa/Johannesburg",
              day: "2-digit",
              month: "short",
              year: "numeric",
            })}
          </Text>
        </View>
      </View>

      <PrintStatus state={print.state} error={print.error} onRetry={() => void print.retry()} noun="Payment slip" />

      <Text className="mt-lg text-sm text-neutral-600">
        The stock is put aside for them. They pay it off under Orders, and collect once the balance is settled.
      </Text>
    </FormScreen>
  );
}
