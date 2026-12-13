import { useCallback, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { tapTarget } from "@sammys/ui/tokens";
import type { ReceiptData } from "@sammys/core";
import { Modal } from "./Modal";
import { renderReceiptEscPos } from "@sammys/core";
import { PrintStatus, useAutoPrint } from "./AutoPrint";
import { printReceipt, shareReceipt } from "../lib/checkout/receipt";
import { sendReceiptViaWhatsApp } from "../lib/checkout/whatsappReceipt";

/**
 * Printing/sharing never blocks or reverses the sale (CLAUDE.md rule 10) — the
 * transaction is already committed by the time this shows. A failure here just
 * offers retry; "Done" always works regardless of print/share outcome.
 */
export function ReceiptActionsModal({
  data,
  onDone,
  heading = "Sale complete",
  doneLabel = "Done — new sale",
}: {
  readonly data: ReceiptData;
  readonly onDone: () => void;
  readonly heading?: string;
  readonly doneLabel?: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const print = useAutoPrint(
    data.deviceReference,
    `Receipt ${data.deviceReference}`,
    useCallback((opts) => renderReceiptEscPos(data, opts), [data]),
  );

  async function handle(action: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not complete that action — you can retry.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={heading} onClose={onDone}>
      {/* The dialog title already says this. It was being printed again at
          text-3xl directly underneath, so "Sale complete" appeared twice and
          pushed the three actions down the card for no information. */}
      <Text className="text-center text-sm text-neutral-500">{data.deviceReference}</Text>

      <PrintStatus state={print.state} error={print.error} onRetry={() => void print.retry()} />

      <View className="mt-md gap-sm">
        {data.customer?.phone && (
          <Pressable
            onPress={() => void handle(() => sendReceiptViaWhatsApp(data, data.customer!.phone))}
            disabled={busy}
            className="items-center justify-center rounded-md bg-success-fg py-sm disabled:opacity-40"
            style={{ minHeight: tapTarget.pos }}
          >
            <Text className="text-base font-medium text-white">
              WhatsApp receipt to {data.customer.fullName}
            </Text>
          </Pressable>
        )}

        <Pressable
          onPress={() => void handle(() => printReceipt(data))}
          disabled={busy}
          className="items-center justify-center rounded-md bg-navy-500 py-sm active:bg-navy-600 disabled:opacity-60"
          style={{ minHeight: tapTarget.pos }}
        >
          <Text className="text-base font-medium text-white">Print receipt</Text>
        </Pressable>
        <Pressable
          onPress={() => void handle(() => shareReceipt(data))}
          disabled={busy}
          className="items-center justify-center rounded-md border border-neutral-300 py-sm disabled:opacity-60"
          style={{ minHeight: tapTarget.pos }}
        >
          <Text className="text-base font-medium text-neutral-700">Share (email / WhatsApp)</Text>
        </Pressable>
      </View>

      {error && (
        <Text className="mt-md text-center text-sm text-danger-fg">
          {error}
        </Text>
      )}

      <Pressable onPress={onDone} className="mt-md items-center justify-center py-sm" style={{ minHeight: tapTarget.web }}>
        <Text className="text-sm font-medium text-neutral-500">{doneLabel}</Text>
      </Pressable>
    </Modal>
  );
}
