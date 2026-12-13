import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { tapTarget } from "@sammys/ui/tokens";
import { formatZar } from "@sammys/core";
import { FormScreen } from "./ListScreen";
import { ManagerApprovalModal } from "./ManagerApprovalModal";
import { RefundModal } from "./RefundModal";
import { loadReceiptData } from "../lib/checkout/loadReceiptData";
import { printReceipt, shareReceipt } from "../lib/checkout/receipt";
import { voidTransaction } from "../lib/checkout/voidTransaction";
import { useStaffSession } from "../lib/staffSession";
import { useStore } from "../lib/useStore";
import { useThisDevice } from "../lib/useThisDevice";

export interface TransactionSummary {
  id: string;
  device_reference: string;
  type: string;
  total_cents: number;
  occurred_at: string;
  is_voided: number;
}

export function TransactionDetailModal({
  transaction,
  shiftId,
  onClose,
  onChanged,
}: {
  readonly transaction: TransactionSummary;
  readonly shiftId: string | null;
  readonly onClose: () => void;
  readonly onChanged: () => void;
}) {
  const { active } = useStaffSession();
  const device = useThisDevice();
  const store = useStore();
  const [confirmingVoid, setConfirmingVoid] = useState(false);
  const [refunding, setRefunding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canVoid = transaction.type === "sale" && transaction.is_voided === 0;
  const canRefund = transaction.type === "sale" && transaction.is_voided === 0;

  async function handlePrint() {
    setBusy(true);
    setError(null);
    try {
      const data = await loadReceiptData(transaction.id, store);
      if (data) await printReceipt(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not print");
    } finally {
      setBusy(false);
    }
  }

  async function handleShare() {
    setBusy(true);
    setError(null);
    try {
      const data = await loadReceiptData(transaction.id, store);
      if (data) await shareReceipt(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not share");
    } finally {
      setBusy(false);
    }
  }

  async function handleVoidApproved(approverStaffId: string, reason: string) {
    if (!device || !active) return;
    setBusy(true);
    setError(null);
    try {
      await voidTransaction({
        storeId: device.storeId,
        deviceId: device.id,
        shiftId,
        staffId: active.id,
        approvedByStaffId: approverStaffId,
        reason,
        originalTransactionId: transaction.id,
      });
      setConfirmingVoid(false);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not void this sale");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <FormScreen title={transaction.device_reference} onClose={onClose}>
        <Text className="text-center text-3xl font-bold text-neutral-900">
          {formatZar(transaction.total_cents)}
        </Text>
        <Text className="text-center text-sm text-neutral-500">
          {new Date(transaction.occurred_at).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg" })}
        </Text>
        {transaction.is_voided === 1 && (
          <Text className="mt-sm text-center text-sm font-medium text-danger-fg">VOIDED</Text>
        )}

        {error && <Text className="mt-md text-sm text-danger-fg">{error}</Text>}

        <View className="mt-lg gap-sm">
          <Pressable
            onPress={() => void handlePrint()}
            disabled={busy}
            className="items-center rounded-md border border-neutral-300 py-md disabled:opacity-60"
            style={{ minHeight: tapTarget.pos, justifyContent: "center" }}
          >
            <Text className="text-sm font-medium text-neutral-700">Reprint</Text>
          </Pressable>
          <Pressable
            onPress={() => void handleShare()}
            disabled={busy}
            className="items-center rounded-md border border-neutral-300 py-md disabled:opacity-60"
            style={{ minHeight: tapTarget.pos, justifyContent: "center" }}
          >
            <Text className="text-sm font-medium text-neutral-700">Share</Text>
          </Pressable>
          {canRefund && (
            <Pressable
              onPress={() => setRefunding(true)}
              disabled={busy}
              className="items-center rounded-md border border-danger-border py-md disabled:opacity-60"
              style={{ minHeight: tapTarget.pos, justifyContent: "center" }}
            >
              <Text className="text-sm font-medium text-danger-fg">Refund...</Text>
            </Pressable>
          )}
          {canVoid && (
            <Pressable
              onPress={() => setConfirmingVoid(true)}
              disabled={busy}
              className="items-center rounded-md bg-danger-bg py-md disabled:opacity-60"
              style={{ minHeight: tapTarget.pos, justifyContent: "center" }}
            >
              <Text className="text-sm font-medium text-danger-fg">Void sale</Text>
            </Pressable>
          )}
        </View>
      </FormScreen>

      {confirmingVoid && (
        <ManagerApprovalModal
          action="void_sale"
          onApproved={(approverId, reason) => void handleVoidApproved(approverId, reason)}
          onCancel={() => setConfirmingVoid(false)}
        />
      )}

      {refunding && (
        <RefundModal
          transactionId={transaction.id}
          shiftId={shiftId}
          onClose={() => setRefunding(false)}
          onRefunded={() => {
            setRefunding(false);
            onChanged(); // same "something changed, reload the list" signal as a void
          }}
        />
      )}
    </>
  );
}
