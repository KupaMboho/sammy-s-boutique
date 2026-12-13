import { useEffect, useRef, useState } from "react";
import { v7 as uuidv7 } from "uuid";
import { Pressable, Text, TextInput, View } from "react-native";
import { tapTarget } from "@sammys/ui/tokens";
import {
  type OrderState,
  type PaymentSlipData,
  type ReceiptData,
  type OrderStatus,
  allowedNextStatuses,
  usesStatusFlow,
  canTransition,
  formatZar,
  orderStatusLabel,
  parseZarToCents,
  suggestedNextStatus,
  transitionLabel,
} from "@sammys/core";
import { recordAccountPayment } from "../lib/orders/createOrder";
import { type OrderDetail, loadOrderDetail } from "../lib/orders/orderLookup";
import { advanceOrderStatus } from "../lib/orders/orderStatus";
import { FormScreen } from "./ListScreen";
import { ManagerApprovalModal } from "./ManagerApprovalModal";
import { collectLayBuy, releaseLayBuyHolds, swapLayBuyLine } from "../lib/layBuy/layBuy";
import { loadLayBuyLines, type LayBuyLine } from "../lib/orders/orderLookup";
import { LayBuySwapModal } from "./LayBuySwapModal";
import { buildReceiptStore } from "../lib/checkout/receiptStore";
import { PaymentSlipPrinter } from "./PaymentSlipPrinter";
import { ReceiptActionsModal } from "./ReceiptActionsModal";
import { loadReceiptData } from "../lib/checkout/loadReceiptData";
import { useStore } from "../lib/useStore";
import { loadOrderDocumentContext, loadBankAccounts } from "../lib/orders/orderLookup";
import { printOrderDocument, shareOrderDocument } from "../lib/orders/orderDocuments";

/** The detail row as the pure lifecycle rules want to see it. */
function toOrderState(detail: OrderDetail): OrderState {
  return {
    status: detail.status as OrderStatus,
    type: detail.type as OrderState["type"],
    quoteTotalCents: detail.quoteTotalCents,
    depositPaidCents: detail.depositPaidCents,
    paymentTermsDays: detail.paymentTermsDays,
  };
}

export function OrderDetailModal({
  orderId,
  storeId,
  deviceId,
  staffId,
  staffName,
  shiftId,
  deviceCode,
  onClose,
}: {
  readonly orderId: string;
  readonly storeId: string;
  readonly deviceId: string;
  readonly staffId: string;
  /** Printed on the payment slip, so the customer knows who served them. */
  readonly staffName: string;
  /** Cash taken here belongs in this till's drawer count. */
  readonly shiftId: string | null;
  /** Needed to raise the sale when a lay-buy is collected. */
  readonly deviceCode: string;
  readonly onClose: () => void;
}) {
  const store = useStore();
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<"cash" | "card" | "eft" | "account">("cash");
  const [saving, setSaving] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  // Synchronous re-entrancy guard. `disabled={saving}` is React state and is not
  // visible within the same tick, so two fast taps both pass it — which on a
  // money path means the write happens twice. A ref flips immediately.
  const inFlight = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [collecting, setCollecting] = useState(false);
  /**
   * The last payment taken on this screen, kept only so it can be printed.
   *
   * A customer paying off an order hands over cash and carries nothing away,
   * so the slip is their whole record of it. This is set after the write, not
   * before — nothing prints for a payment that did not commit.
   */
  const [lastPayment, setLastPayment] = useState<{ id: string; data: PaymentSlipData } | null>(null);
  /**
   * The sale raised when a lay-buy is collected.
   *
   * Collection is the moment goods leave the shop, so it earns a full sale
   * receipt rather than a payment slip — there is nothing left owing and
   * nothing left held.
   */
  const [collectedReceipt, setCollectedReceipt] = useState<ReceiptData | null>(null);
  const [layBuyLines, setLayBuyLines] = useState<readonly LayBuyLine[]>([]);
  const [swapping, setSwapping] = useState<LayBuyLine | null>(null);

  /** Only a lay-buy still being paid off can have its items changed. */
  const canSwap = detail?.type === "lay_buy" && detail.status !== "collected" && detail.status !== "cancelled";

  useEffect(() => {
    if (!canSwap || !detail) {
      setLayBuyLines([]);
      return;
    }
    void loadLayBuyLines(detail.id).then(setLayBuyLines);
  }, [canSwap, detail]);

  async function swap(next: { variantId: string; description: string; unitPriceCents: number }): Promise<void> {
    if (!swapping || !detail) return;
    setError(null);
    try {
      await swapLayBuyLine({
        orderId: detail.id,
        lineId: swapping.id,
        storeId,
        deviceId,
        staffId,
        newVariantId: next.variantId,
        newDescription: next.description,
        newUnitPriceCents: next.unitPriceCents,
        newQty: swapping.qty,
      });
      setSwapping(null);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not change that item");
    }
  }

  async function collect(): Promise<void> {
    if (!detail || shiftId === null) return;
    setError(null);
    setCollecting(true);
    try {
      const { transactionId } = await collectLayBuy({
        orderId: detail.id,
        storeId,
        deviceId,
        deviceCode,
        shiftId,
        staffId,
        customerId: detail.customerId ?? null,
      });
      await reload();
      // After the reload, never instead of it: the goods are out and the order
      // is closed whether or not a receipt can be built (CLAUDE.md rule 10).
      setCollectedReceipt(await loadReceiptData(transactionId, store));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not collect this lay-buy");
    } finally {
      setCollecting(false);
    }
  }
  const [paid, setPaid] = useState(false);
  // Cancelling is a manager action (§19) — held here until a PIN authorises it.
  const [confirmingCancel, setConfirmingCancel] = useState(false);

  async function applyStatus(next: OrderStatus, approvedByStaffId?: string, reason?: string) {
    if (!detail) return;
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setError(null);
    try {
      await advanceOrderStatus({
        storeId,
        deviceId,
        staffId,
        orderId,
        order: toOrderState(detail),
        next,
        approvedByStaffId: approvedByStaffId ?? null,
        reason: reason ?? null,
      });
      // Cancelling a lay-buy has to give the gowns back. The hold was taken
      // when the lay-buy started and nothing else releases it — without this
      // the stock stays reserved for an order that no longer exists, and the
      // shelf slowly empties of gowns nobody can sell.
      //
      // After the status write, not before: a release followed by a failed
      // cancel would put the stock back while the lay-buy still claimed it.
      if (next === "cancelled" && detail.type === "lay_buy") {
        try {
          await releaseLayBuyHolds({ orderId, storeId, deviceId, staffId });
        } catch {
          // The cancel itself has already gone through. Saying "could not
          // update this order" would be false and would invite a retry that
          // cannot help, so name what is actually outstanding.
          throw new Error(
            "The lay-buy was cancelled, but the gowns were not put back into stock. Tell a manager to check stock for this order.",
          );
        }
      }
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update this order");
    } finally {
      setSaving(false);
      inFlight.current = false;
    }
  }

  async function reload() {
    setDetail(await loadOrderDetail(orderId));
  }

  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);

  async function handleTakePayment() {
    if (!detail) return;
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setError(null);
    try {
      const cents = parseZarToCents(amount || "0");
      if (cents <= 0) throw new Error("Enter an amount to take");
      if (cents > detail.balanceDueCents) {
        throw new Error(`Cannot exceed the balance due (${formatZar(detail.balanceDueCents)})`);
      }
      await recordAccountPayment({ storeId, orderId, staffId, shiftId, amountCents: cents, method });
      setLastPayment({
        id: uuidv7(),
        data: {
          store: buildReceiptStore(store),
          reference: detail.reference,
          occurredAt: new Date(),
          cashierName: staffName,
          customerName: null,
          method,
          amountCents: cents,
          previouslyPaidCents: detail.depositPaidCents,
          orderTotalCents: detail.quoteTotalCents,
          balanceCents: detail.balanceDueCents - cents,
          collectBy: detail.promisedDate ? new Date(`${detail.promisedDate}T00:00:00Z`) : null,
        },
      });
      setAmount("");
      setPaid(true);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record this payment");
    } finally {
      setSaving(false);
      inFlight.current = false;
    }
  }

  if (!detail) {
    return (
      <FormScreen title="Order" onClose={onClose}>
        <Text className="text-sm text-neutral-500">Loading...</Text>
      </FormScreen>
    );
  }

  async function emitDocument(kind: "quotation" | "invoice", how: "print" | "share") {
    if (!detail) return;
    setDocError(null);
    try {
      const context = await loadOrderDocumentContext(detail.id);
      const bankAccounts = await loadBankAccounts(storeId);
      const input = {
        store: buildReceiptStore(store),
        reference: detail.reference,
        customerName: context.customerName,
        customerPhone: context.customerPhone,
        institution: context.institution,
        lines: context.lines,
        quoteTotalCents: detail.quoteTotalCents,
        subtotalCents: detail.subtotalCents,
        discountCents: detail.discountCents,
        deliveryCents: detail.deliveryCents,
        depositPaidCents: detail.depositPaidCents,
        paymentTermsDays: detail.paymentTermsDays,
        bankAccounts,
      };
      if (how === "print") await printOrderDocument(kind, input);
      else await shareOrderDocument(kind, input);
    } catch (error) {
      // A failed document must never read as a failed order — the order is
      // untouched either way, exactly as a failed receipt never unwinds a sale.
      setDocError(error instanceof Error ? error.message : "Could not produce the document");
    }
  }

  // Takes over the screen: the customer is standing there with their gown and
  // the receipt is the last thing owed to them, not one option among several.
  if (collectedReceipt) {
    return (
      <ReceiptActionsModal
        data={collectedReceipt}
        heading="Lay-buy collected"
        doneLabel="Done"
        onDone={() => setCollectedReceipt(null)}
      />
    );
  }

  return (
    <FormScreen title={detail.reference} subtitle={detail.status.replace(/_/g, " ")} onClose={onClose}>
      <View className="mb-md flex-row flex-wrap gap-sm">
        {(["quotation", "invoice"] as const).map((kind) => (
          <View key={kind} className="flex-row gap-xs">
            <Pressable
              onPress={() => void emitDocument(kind, "print")}
              className="rounded-md border border-neutral-300 px-sm py-sm active:bg-neutral-100"
              style={{ minHeight: tapTarget.web, justifyContent: "center" }}
            >
              <Text className="text-sm font-medium capitalize text-neutral-900">Print {kind}</Text>
            </Pressable>
            <Pressable
              onPress={() => void emitDocument(kind, "share")}
              className="rounded-md border border-neutral-300 px-sm py-sm active:bg-neutral-100"
              style={{ minHeight: tapTarget.web, justifyContent: "center" }}
            >
              <Text className="text-sm font-medium text-neutral-900">Share</Text>
            </Pressable>
          </View>
        ))}
      </View>
      {docError && <Text className="mb-md text-sm text-danger-fg">{docError}</Text>}

      <View className="flex-row justify-between">
        <Text className="text-sm text-neutral-600">Status</Text>
        <Text className="text-sm font-medium text-neutral-900">
          {orderStatusLabel(detail.status as OrderStatus)}
        </Text>
      </View>
      <View className="mt-xs flex-row justify-between">
        <Text className="text-sm text-neutral-600">Quote total</Text>
        <Text className="text-sm text-neutral-900">{formatZar(detail.quoteTotalCents)}</Text>
      </View>
      <View className="mt-xs flex-row justify-between">
        <Text className="text-sm text-neutral-600">Paid so far</Text>
        <Text className="text-sm text-neutral-900">{formatZar(detail.depositPaidCents)}</Text>
      </View>
      <View className="mt-xs flex-row justify-between border-t border-neutral-100 pt-xs">
        <Text className="text-base font-semibold text-neutral-900">Balance due</Text>
        <Text className="text-lg font-bold text-neutral-900">{formatZar(Math.max(0, detail.balanceDueCents))}</Text>
      </View>

      {/* What is being held, and the way to change it. Shown only while the
          lay-buy is still being paid off — once the gown has gone there is
          nothing to swap. */}
      {canSwap && layBuyLines.length > 0 && (
        <View className="mt-lg border-t border-neutral-100 pt-md">
          <Text className="text-sm font-medium text-neutral-700">Items held</Text>
          <View className="mt-xs gap-sm">
            {layBuyLines.map((line) => (
              <View
                key={line.id}
                className="flex-row items-center justify-between rounded-md border border-neutral-200 bg-white px-md py-sm"
              >
                <View className="flex-1 pr-sm">
                  <Text className="text-sm text-neutral-900" numberOfLines={2}>
                    {line.description}
                  </Text>
                  <Text className="mt-xs text-xs text-neutral-500">
                    {line.qty} x {formatZar(line.unitPriceCents)}
                  </Text>
                </View>
                <Pressable
                  onPress={() => setSwapping(line)}
                  className="rounded-md border border-neutral-300 px-md py-xs active:bg-neutral-50"
                  style={{ minHeight: tapTarget.web, justifyContent: "center" }}
                >
                  <Text className="text-sm font-medium text-navy-500">Change</Text>
                </Pressable>
              </View>
            ))}
          </View>
        </View>
      )}

      {/* A lay-buy is collected, not "advanced": the gown leaves, the hold is
          released, and the instalments stop being money held and become a
          sale. Offered only once the balance is clear — handing over a gown
          that is half paid for is the mistake this whole feature exists to
          prevent. */}
      {/* Not on a cancelled one either. A lay-buy that was cancelled and
          happens to be paid up would otherwise still offer Collect, and
          handing the gown over would raise a sale against a dead order. */}
      {detail.type === "lay_buy" && detail.status !== "collected" && detail.status !== "cancelled" && (
        <View className="mt-lg border-t border-neutral-100 pt-md">
          <Pressable
            onPress={() => void collect()}
            disabled={collecting || detail.balanceDueCents > 0 || shiftId === null}
            className="items-center justify-center rounded-md bg-success-fg py-md disabled:opacity-40"
            style={{ minHeight: tapTarget.posPrimary }}
          >
            <Text className="text-lg font-semibold text-white">
              {collecting ? "Handing over..." : "Collect — hand the gown over"}
            </Text>
          </Pressable>
          {detail.balanceDueCents > 0 && (
            <Text className="mt-xs text-center text-xs text-neutral-500">
              {formatZar(detail.balanceDueCents)} still to pay before this can be collected.
            </Text>
          )}
          {shiftId === null && (
            <Text className="mt-xs text-center text-xs text-neutral-500">
              Open a till before collecting — the sale belongs to a shift.
            </Text>
          )}
        </View>
      )}

      <OrderStatusActions
        detail={detail}
        saving={saving}
        onAdvance={(next) => void applyStatus(next)}
        onRequestCancel={() => setConfirmingCancel(true)}
      />

      {detail.balanceDueCents > 0 && (
        <View className="mt-lg border-t border-neutral-100 pt-md">
          <Text className="text-sm font-medium text-neutral-700">Take a payment</Text>
          <TextInput
            value={amount}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
            placeholder="0.00"
            className="mt-xs rounded-md border border-neutral-300 px-sm py-sm text-base"
            style={{ minHeight: tapTarget.web }}
          />
          <View className="mt-xs flex-row gap-xs">
            {(["cash", "card", "eft", "account"] as const).map((m) => (
              <Pressable
                key={m}
                onPress={() => setMethod(m)}
                className={`rounded-md border px-sm py-xs ${method === m ? "border-navy-500 bg-navy-500" : "border-neutral-300"}`}
                style={{ minHeight: 36, justifyContent: "center" }}
              >
                <Text className={`text-xs font-medium capitalize ${method === m ? "text-white" : "text-neutral-700"}`}>{m}</Text>
              </Pressable>
            ))}
          </View>

          {error && <Text className="mt-xs text-sm text-danger-fg">{error}</Text>}
          {paid && !error && <Text className="mt-xs text-sm text-success-fg">Payment recorded.</Text>}
          {lastPayment && <PaymentSlipPrinter key={lastPayment.id} id={lastPayment.id} data={lastPayment.data} />}

          <Pressable
            onPress={() => void handleTakePayment()}
            disabled={saving}
            className="mt-md items-center rounded-md bg-success-fg py-sm disabled:opacity-40"
            style={{ minHeight: tapTarget.pos, justifyContent: "center" }}
          >
            <Text className="text-base font-medium text-white">{saving ? "Saving..." : "Record payment"}</Text>
          </Pressable>
        </View>
      )}

      {swapping && (
        <LayBuySwapModal line={swapping} onSwap={(next) => void swap(next)} onClose={() => setSwapping(null)} />
      )}

      {confirmingCancel && (
        <ManagerApprovalModal
          action="cancel_order"
          onApproved={(approverStaffId, reason) => {
            setConfirmingCancel(false);
            void applyStatus("cancelled", approverStaffId, reason);
          }}
          onCancel={() => setConfirmingCancel(false)}
        />
      )}
    </FormScreen>
  );
}

/**
 * The lifecycle controls. Only transitions the order can legally make are
 * offered, and one that's blocked for a *reason the cashier can act on* (an
 * unpaid balance) says so rather than silently disappearing — otherwise the
 * screen looks broken when the real answer is "take the money first".
 */
function OrderStatusActions({
  detail,
  saving,
  onAdvance,
  onRequestCancel,
}: {
  readonly detail: OrderDetail;
  readonly saving: boolean;
  readonly onAdvance: (next: OrderStatus) => void;
  readonly onRequestCancel: () => void;
}) {
  const order = toOrderState(detail);
  const suggested = suggestedNextStatus(order);
  const suggestedVerdict = suggested ? canTransition(order, suggested) : null;
  // A lay-buy has no status steps at all — it is collected at the till. Left
  // unfiltered these rendered as a row of permanently disabled buttons, which
  // invites a cashier to keep tapping something that will never work.
  const others = (usesStatusFlow(order.type) ? allowedNextStatuses(order.status) : []).filter(
    (next) => next !== suggested && next !== "cancelled",
  );
  const canCancel = allowedNextStatuses(order.status).includes("cancelled");

  if (!suggested && !canCancel && others.length === 0) {
    return (
      <Text className="mt-lg border-t border-neutral-100 pt-md text-sm text-neutral-500">
        This order is {orderStatusLabel(order.status).toLowerCase()} — no further changes.
      </Text>
    );
  }

  return (
    <View className="mt-lg border-t border-neutral-100 pt-md">
      {suggested && (
        <>
          <Pressable
            onPress={() => onAdvance(suggested)}
            disabled={saving || suggestedVerdict?.kind !== "ok"}
            className="items-center rounded-md bg-navy-500 py-md active:bg-navy-600 disabled:opacity-40"
            style={{ minHeight: tapTarget.pos, justifyContent: "center" }}
          >
            <Text className="text-base font-medium text-white">{transitionLabel(suggested)}</Text>
          </Pressable>
          {suggestedVerdict?.kind === "blocked" && (
            <Text className="mt-xs text-center text-xs text-warning-fg">{suggestedVerdict.reason}</Text>
          )}
        </>
      )}

      {others.length > 0 && (
        <View className="mt-sm flex-row flex-wrap gap-sm">
          {others.map((next) => {
            const verdict = canTransition(order, next);
            return (
              <Pressable
                key={next}
                onPress={() => onAdvance(next)}
                disabled={saving || verdict.kind !== "ok"}
                className="flex-1 items-center rounded-md border border-neutral-300 py-sm disabled:opacity-40"
                style={{ minHeight: tapTarget.web, justifyContent: "center" }}
              >
                <Text className="text-sm font-medium text-neutral-700">{transitionLabel(next)}</Text>
              </Pressable>
            );
          })}
        </View>
      )}

      {canCancel && (
        <Pressable
          onPress={onRequestCancel}
          disabled={saving}
          className="mt-sm items-center py-sm"
          style={{ minHeight: tapTarget.web, justifyContent: "center" }}
        >
          <Text className="text-sm font-medium text-danger-fg">Cancel order (manager)</Text>
        </Pressable>
      )}
    </View>
  );
}
