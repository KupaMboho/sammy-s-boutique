import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { tapTarget } from "@sammys/ui/tokens";
import { formatZar, validateRefundQty } from "@sammys/core";
import { FormScreen } from "./ListScreen";
import { ReceiptActionsModal } from "./ReceiptActionsModal";
import { buildReceiptStore } from "../lib/checkout/receiptStore";
import { useStore } from "../lib/useStore";
import { ManagerApprovalModal } from "./ManagerApprovalModal";
import { type RefundableLineWithHistory, loadRefundableLines, refundTransaction } from "../lib/checkout/refundTransaction";
import type { ReceiptData } from "@sammys/core";
import { useStaffSession } from "../lib/staffSession";
import { useThisDevice } from "../lib/useThisDevice";

const METHODS: { key: "cash" | "card" | "eft"; label: string }[] = [
  { key: "cash", label: "Cash" },
  { key: "card", label: "Card" },
  { key: "eft", label: "EFT" },
];

export function RefundModal({
  transactionId,
  shiftId,
  onClose,
  onRefunded,
}: {
  readonly transactionId: string;
  readonly shiftId: string | null;
  readonly onClose: () => void;
  readonly onRefunded: () => void;
}) {
  const { active } = useStaffSession();
  const device = useThisDevice();
  const [lines, setLines] = useState<readonly RefundableLineWithHistory[] | null>(null);
  const [selectedQty, setSelectedQty] = useState<Record<string, number>>({});
  const [method, setMethod] = useState<"cash" | "card" | "eft">("cash");
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const store = useStore();
  const [slip, setSlip] = useState<ReceiptData | null>(null);

  useEffect(() => {
    void loadRefundableLines(transactionId).then(setLines);
  }, [transactionId]);

  function remaining(line: RefundableLineWithHistory): number {
    return line.originalQty - line.alreadyRefundedQty;
  }

  function setQty(variantId: string, qty: number, max: number) {
    setSelectedQty((prev) => ({ ...prev, [variantId]: Math.max(0, Math.min(qty, max)) }));
  }

  const linesToRefund = (lines ?? [])
    .filter((line) => (selectedQty[line.variantId] ?? 0) > 0)
    .map((line) => ({
      variantId: line.variantId,
      description: line.description,
      qty: selectedQty[line.variantId] ?? 0,
      unitPriceCents: line.unitPriceCents,
    }));

  const refundTotalCents = linesToRefund.reduce((sum, line) => sum + line.qty * line.unitPriceCents, 0);

  async function handleApproved(approverStaffId: string, reason: string) {
    if (!device || !active) return;
    setBusy(true);
    setError(null);
    try {
      const result = await refundTransaction({
        storeId: device.storeId,
        deviceId: device.id,
        shiftId,
        staffId: active.id,
        approvedByStaffId: approverStaffId,
        reason,
        originalTransactionId: transactionId,
        lines: linesToRefund,
        method,
      });
      setConfirming(false);
      // A refund had no receipt at all. It is the one slip a customer most
      // needs — proof they were given money back — and with nothing to show,
      // auto-printing had nothing to print either.
      setSlip({
        kind: "refund",
        store: buildReceiptStore(store),
        deviceReference: result.deviceReference,
        serverInvoiceNo: null,
        occurredAt: new Date(result.occurredAt),
        cashierName: active.fullName,
        lines: linesToRefund.map((line) => ({
          description: line.description,
          qty: line.qty,
          unitPriceCents: line.unitPriceCents,
          discountCents: 0,
          lineTotalCents: line.qty * line.unitPriceCents,
        })),
        subtotalCents: refundTotalCents,
        discountCents: 0,
        taxCents: 0,
        totalCents: refundTotalCents,
        payments: [{ method, amountCents: refundTotalCents, tenderedCents: null, changeCents: null }],
        hire: null,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not process this refund");
    } finally {
      setBusy(false);
    }
  }

  if (slip) {
    return (
      <ReceiptActionsModal
        data={slip}
        heading="Refund complete"
        doneLabel="Done"
        onDone={() => {
          setSlip(null);
          onRefunded();
        }}
      />
    );
  }

  return (
    <>
      <FormScreen title="Refund" onClose={onClose}>
        {lines === null ? (
          <Text className="text-sm text-neutral-500">Loading...</Text>
        ) : lines.length === 0 ? (
          // A sale made only of fees — a delivery charge, an other charge —
          // has nothing to hand back here. Saying "no lines" invites the
          // cashier to think the sale is broken.
          <Text className="text-sm text-neutral-500">
            Nothing on this sale can be refunded here. Delivery and other charges are not returnable items; a
            hire comes back through Returns.
          </Text>
        ) : (
          <>
            <View className="gap-sm">
              {lines.map((line) => {
                const max = remaining(line);
                const qty = selectedQty[line.variantId] ?? 0;
                const check = qty > 0 ? validateRefundQty({ originalQty: line.originalQty, alreadyRefundedQty: line.alreadyRefundedQty, requestedQty: qty }) : { ok: true as const };
                return (
                  <View key={line.variantId} className="rounded-md border border-neutral-200 p-sm">
                    <Text className="text-sm font-medium text-neutral-900">{line.description}</Text>
                    <Text className="text-xs text-neutral-500">
                      {formatZar(line.unitPriceCents)} each · {max} of {line.originalQty} refundable
                    </Text>
                    {max === 0 ? (
                      <Text className="mt-xs text-xs text-neutral-400">Fully refunded already</Text>
                    ) : (
                      <View className="mt-xs flex-row items-center gap-sm">
                        <Pressable
                          onPress={() => setQty(line.variantId, qty - 1, max)}
                          style={{ width: 36, height: 36, alignItems: "center", justifyContent: "center" }}
                          className="rounded-full bg-neutral-100"
                        >
                          <Text className="text-base font-medium">−</Text>
                        </Pressable>
                        <Text className="w-8 text-center text-base font-medium">{qty}</Text>
                        <Pressable
                          onPress={() => setQty(line.variantId, qty + 1, max)}
                          style={{ width: 36, height: 36, alignItems: "center", justifyContent: "center" }}
                          className="rounded-full bg-neutral-100"
                        >
                          <Text className="text-base font-medium">+</Text>
                        </Pressable>
                      </View>
                    )}
                    {!check.ok && <Text className="mt-xs text-xs text-danger-fg">{check.error}</Text>}
                  </View>
                );
              })}
            </View>

            <Text className="mt-md text-sm font-medium text-neutral-700">Refund via</Text>
            <View className="mt-xs flex-row gap-sm">
              {METHODS.map((m) => (
                <Pressable
                  key={m.key}
                  onPress={() => setMethod(m.key)}
                  className={`flex-1 items-center rounded-md py-sm ${method === m.key ? "bg-navy-500" : "bg-neutral-100"}`}
                  style={{ minHeight: tapTarget.web, justifyContent: "center" }}
                >
                  <Text className={method === m.key ? "text-white" : "text-neutral-700"}>{m.label}</Text>
                </Pressable>
              ))}
            </View>

            <Text className="mt-lg text-center text-3xl font-bold text-neutral-900">
              {formatZar(refundTotalCents)}
            </Text>

            {error && <Text className="mt-md text-sm text-danger-fg">{error}</Text>}

            <Pressable
              onPress={() => setConfirming(true)}
              disabled={linesToRefund.length === 0 || busy}
              className="mt-lg items-center rounded-md bg-danger-fg py-md disabled:opacity-40"
              style={{ minHeight: tapTarget.posPrimary, justifyContent: "center" }}
            >
              <Text className="text-lg font-semibold text-white">Refund {formatZar(refundTotalCents)}</Text>
            </Pressable>
          </>
        )}
      </FormScreen>

      {confirming && (
        <ManagerApprovalModal
          action="refund"
          onApproved={(approverId, reason) => void handleApproved(approverId, reason)}
          onCancel={() => setConfirming(false)}
        />
      )}
    </>
  );
}
