import { useCallback } from "react";
import { renderPaymentSlipEscPos, type PaymentSlipData } from "@sammys/core";
import { PrintStatus, useAutoPrint } from "./AutoPrint";

/**
 * Prints the slip for one payment, and shows how that went.
 *
 * Mount it with a `key` unique to the payment. Each instalment is its own
 * event, and the print guard inside `useAutoPrint` lives for the life of the
 * component — so a remount is what makes the second payment of the day print
 * instead of being mistaken for a repeat of the first.
 */
export function PaymentSlipPrinter({ id, data }: { readonly id: string; readonly data: PaymentSlipData }) {
  const print = useAutoPrint(
    `payment-${id}`,
    `Payment slip ${data.reference}`,
    useCallback((opts) => renderPaymentSlipEscPos(data, opts), [data]),
  );
  return <PrintStatus state={print.state} error={print.error} onRetry={() => void print.retry()} noun="Payment slip" />;
}
