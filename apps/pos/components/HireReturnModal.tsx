import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { tapTarget } from "@sammys/ui/tokens";
import {
  type DamageFeeTier,
  type HireLineState,
  type HirePolicy,
  type ReceiptData,
  type ReturnedLineInput,
  buildReturnSettlement,
  formatZar,
  parseZarToCents,
} from "@sammys/core";
import {
  type HireLineForReturn,
  loadActiveDamageFeeTiers,
  loadDepositRemainingForAgreement,
  loadHireLinesForAgreement,
  loadHirePolicyById,
} from "../lib/hire/hireLineLookup";
import { hireReturnTransaction } from "../lib/checkout/hireReturnTransaction";
import { buildReceiptStore } from "../lib/checkout/receiptStore";
import type { StoreRow } from "../lib/useStore";
import type { SelectedAgreement } from "./ReturnsSearchModal";
import { FormScreen } from "./ListScreen";
import { ReceiptActionsModal } from "./ReceiptActionsModal";

const METHODS: { key: "cash" | "card" | "eft"; label: string }[] = [
  { key: "cash", label: "Cash" },
  { key: "card", label: "Card" },
  { key: "eft", label: "EFT" },
];

interface LineSelection {
  qtyOk: number;
  qtyDamaged: number;
  qtyLost: number;
  damageTierId: string | null;
  lossTierId: string | null;
}

function emptySelection(): LineSelection {
  return { qtyOk: 0, qtyDamaged: 0, qtyLost: 0, damageTierId: null, lossTierId: null };
}

export function HireReturnModal({
  selection,
  storeId,
  deviceId,
  deviceCode,
  shiftId,
  staffId,
  staffName,
  store,
  onClose,
  onCompleted,
}: {
  readonly selection: SelectedAgreement;
  readonly storeId: string;
  readonly deviceId: string;
  readonly deviceCode: string;
  readonly shiftId: string;
  readonly staffId: string;
  readonly staffName: string;
  readonly store: StoreRow | null;
  readonly onClose: () => void;
  readonly onCompleted: () => void;
}) {
  const [lines, setLines] = useState<readonly HireLineForReturn[] | null>(null);
  const [policy, setPolicy] = useState<HirePolicy | null>(null);
  const [tiers, setTiers] = useState<readonly DamageFeeTier[]>([]);
  const [depositPoolCents, setDepositPoolCents] = useState(0);
  const [loading, setLoading] = useState(true);
  const [selections, setSelections] = useState<Record<string, LineSelection>>({});
  const [owedMethod, setOwedMethod] = useState<"cash" | "card" | "eft">("cash");
  const [owedTendered, setOwedTendered] = useState("");
  const [refundMethod, setRefundMethod] = useState<"cash" | "card" | "eft">("cash");
  const [submitting, setSubmitting] = useState(false);
  // Synchronous re-entrancy guard. `disabled={submitting}` is React state and is not
  // visible within the same tick, so two fast taps both pass it — which on a
  // money path means the write happens twice. A ref flips immediately.
  const inFlight = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [completedReceipt, setCompletedReceipt] = useState<ReceiptData | "none" | null>(null);

  useEffect(() => {
    void (async () => {
      const [loadedLines, loadedPolicy, loadedTiers, loadedPool] = await Promise.all([
        loadHireLinesForAgreement(selection.agreement.id),
        loadHirePolicyById(selection.agreement.hirePolicyId),
        loadActiveDamageFeeTiers(),
        loadDepositRemainingForAgreement(selection.agreement.id),
      ]);
      setLines(loadedLines);
      setPolicy(loadedPolicy);
      setTiers(loadedTiers);
      setDepositPoolCents(loadedPool);
      setLoading(false);
    })();
  }, [selection.agreement.id, selection.agreement.hirePolicyId]);

  function selectionFor(lineId: string): LineSelection {
    return selections[lineId] ?? emptySelection();
  }

  function updateSelection(lineId: string, patch: Partial<LineSelection>, max: number) {
    setSelections((prev) => {
      const current = prev[lineId] ?? emptySelection();
      const next = { ...current, ...patch };
      const total = next.qtyOk + next.qtyDamaged + next.qtyLost;
      if (total > max) return prev; // never let the three counters exceed what's outstanding
      return { ...prev, [lineId]: next };
    });
  }

  const coreLines: readonly HireLineState[] = useMemo(
    () =>
      (lines ?? []).map((line) => ({
        id: line.id,
        variantId: line.variantId,
        qtyOut: line.qtyOut,
        qtyReturned: line.qtyReturned,
        qtyLost: line.qtyLost,
        qtyDamaged: line.qtyDamaged,
        depositCentsPerUnit: line.depositCentsPerUnit,
        replacementValueCents: line.replacementValueCents,
        dueDate: new Date(line.dueDate),
      })),
    [lines],
  );

  const returned: readonly ReturnedLineInput[] = useMemo(
    () =>
      Object.entries(selections)
        .filter(([, sel]) => sel.qtyOk + sel.qtyDamaged + sel.qtyLost > 0)
        .map(([lineId, sel]) => ({
          hireLineId: lineId,
          qtyOk: sel.qtyOk,
          qtyDamaged: sel.qtyDamaged,
          qtyLost: sel.qtyLost,
          damageTierId: sel.damageTierId,
          lossTierId: sel.lossTierId,
        })),
    [selections],
  );

  const plan = useMemo(() => {
    if (!policy || returned.length === 0) return null;
    return buildReturnSettlement(coreLines, returned, policy, tiers, new Date(), depositPoolCents);
  }, [coreLines, returned, policy, tiers, depositPoolCents]);

  async function handleComplete() {
    if (!plan || plan.kind !== "ok") return;
    if (inFlight.current) return;
    inFlight.current = true;
    setSubmitting(true);
    setError(null);
    try {
      let tenderedCents: number | undefined;
      if (owedMethod === "cash" && owedTendered.trim() !== "") {
        try {
          tenderedCents = parseZarToCents(owedTendered);
          if (tenderedCents < 0) throw new Error("negative");
        } catch {
          setError("Enter a valid rand amount tendered, or leave it blank");
          setSubmitting(false);
          inFlight.current = false;
          return;
        }
      }
      const result = await hireReturnTransaction({
        storeId,
        deviceId,
        deviceCode,
        shiftId,
        staffId,
        hireAgreementId: selection.agreement.id,
        originalTransactionId: selection.agreement.transactionId,
        plan,
        owedMethod,
        owedTenderedCents: tenderedCents,
        refundMethod,
      });

      const fee = plan.feeTransaction;
      if (!result.feeDeviceReference && !result.refundDeviceReference) {
        // Nothing charged, nothing refunded — no transaction was written, so
        // there's nothing to print (BRIEF's "return slip" is for a real
        // financial event; a return that only released stock isn't one).
        setCompletedReceipt("none");
      } else {
        setCompletedReceipt({
          store: buildReceiptStore(store),
          deviceReference: result.feeDeviceReference ?? result.refundDeviceReference ?? "",
          serverInvoiceNo: null,
          occurredAt: new Date(result.occurredAt),
          cashierName: staffName,
          lines: (fee?.lines ?? []).map((line) => ({
            description: `${line.feeKind[0]!.toUpperCase()}${line.feeKind.slice(1)} fee`,
            qty: 1,
            unitPriceCents: line.amountCents,
            discountCents: 0,
            lineTotalCents: line.amountCents,
          })),
          subtotalCents: fee?.totalCents ?? 0,
          discountCents: 0,
          taxCents: 0,
          totalCents: fee?.totalCents ?? 0,
          payments: [
            ...(fee && fee.depositAppliedCents > 0
              ? [{ method: "deposit_applied" as const, amountCents: fee.depositAppliedCents, tenderedCents: null, changeCents: null }]
              : []),
            ...(fee && fee.balanceOwedCents > 0
              ? [
                  {
                    method: owedMethod,
                    amountCents: fee.balanceOwedCents,
                    tenderedCents: owedMethod === "cash" && tenderedCents ? tenderedCents : null,
                    changeCents:
                      owedMethod === "cash" && tenderedCents ? tenderedCents - fee.balanceOwedCents : null,
                  },
                ]
              : []),
          ],
          hire: null,
          depositRefundedCents: plan.refundTransaction?.amountCents,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not process this return");
    } finally {
      setSubmitting(false);
      inFlight.current = false;
    }
  }

  if (loading) {
    return (
      <FormScreen title="Process return" onClose={onClose}>
        <Text className="text-sm text-neutral-500">Loading...</Text>
      </FormScreen>
    );
  }

  if (!policy) {
    return (
      <FormScreen title="Process return" onClose={onClose}>
        <Text className="text-base font-medium text-neutral-900">Hire policy not configured</Text>
        <Text className="mt-xs text-sm text-neutral-500">
          This device hasn't synced a hire policy yet, so a return can't be settled offline.
        </Text>
      </FormScreen>
    );
  }

  if (completedReceipt === "none") {
    return (
      <FormScreen title="Return recorded" onClose={onCompleted}>
        <Text className="text-center text-3xl font-bold text-success-fg">Return recorded</Text>
        <Text className="mt-xs text-center text-sm text-neutral-500">Nothing owed, nothing to refund.</Text>
        <Pressable
          onPress={onCompleted}
          className="mt-lg items-center rounded-md bg-navy-500 py-md active:bg-navy-600"
          style={{ minHeight: tapTarget.posPrimary, justifyContent: "center" }}
        >
          <Text className="text-base font-medium text-white">Done</Text>
        </Pressable>
      </FormScreen>
    );
  }

  if (completedReceipt) {
    return (
      <ReceiptActionsModal
        data={completedReceipt}
        heading="Return complete"
        doneLabel="Done"
        onDone={onCompleted}
      />
    );
  }

  return (
    <FormScreen title={`Return — ${selection.customerName}`} onClose={onClose}>
      {lines === null || lines.length === 0 ? (
        <Text className="text-sm text-neutral-500">Nothing outstanding on this hire.</Text>
      ) : (
        <View className="gap-md">
          {lines.map((line) => {
            const sel = selectionFor(line.id);
            const remaining = line.qtyOutstanding - (sel.qtyOk + sel.qtyDamaged + sel.qtyLost);
            const damagedTiers = tiers.filter((t) => t.condition === "damaged");
            const lostTiers = tiers.filter((t) => t.condition === "lost");
            return (
              <View key={line.id} className="rounded-md border border-neutral-200 p-sm">
                <Text className="text-sm font-medium text-neutral-900">{line.description}</Text>
                <Text className="text-xs text-neutral-500">{line.qtyOutstanding} outstanding · {remaining} unassigned</Text>

                <View className="mt-sm gap-xs">
                  <Counter
                    label="OK"
                    value={sel.qtyOk}
                    onChange={(v) => updateSelection(line.id, { qtyOk: v }, line.qtyOutstanding)}
                  />
                  <Counter
                    label="Damaged"
                    value={sel.qtyDamaged}
                    onChange={(v) => updateSelection(line.id, { qtyDamaged: v }, line.qtyOutstanding)}
                  />
                  {sel.qtyDamaged > 0 && (
                    <TierPicker tiers={damagedTiers} selected={sel.damageTierId} onSelect={(id) => updateSelection(line.id, { damageTierId: id }, line.qtyOutstanding)} />
                  )}
                  <Counter
                    label="Lost"
                    value={sel.qtyLost}
                    onChange={(v) => updateSelection(line.id, { qtyLost: v }, line.qtyOutstanding)}
                  />
                  {sel.qtyLost > 0 && (
                    <TierPicker tiers={lostTiers} selected={sel.lossTierId} onSelect={(id) => updateSelection(line.id, { lossTierId: id }, line.qtyOutstanding)} />
                  )}
                </View>
              </View>
            );
          })}
        </View>
      )}

      {plan && plan.kind === "unconfigured" && (
        <View className="mt-md rounded-md bg-warning-bg p-sm">
          {plan.reasons.map((reason, index) => (
            <Text key={index} className="text-sm text-warning-fg">
              {reason}
            </Text>
          ))}
        </View>
      )}

      {plan && plan.kind === "invalid" && (
        <View className="mt-md rounded-md bg-danger-bg p-sm">
          {plan.errors.map((err, index) => (
            <Text key={index} className="text-sm text-danger-fg">
              {err}
            </Text>
          ))}
        </View>
      )}

      {plan && plan.kind === "ok" && (
        <View className="mt-md gap-sm border-t border-neutral-100 pt-md">
          {plan.feeTransaction && (
            <>
              <View className="flex-row justify-between">
                <Text className="text-sm text-neutral-600">Fees charged</Text>
                <Text className="text-sm text-neutral-900">{formatZar(plan.feeTransaction.totalCents)}</Text>
              </View>
              {plan.feeTransaction.depositAppliedCents > 0 && (
                <View className="flex-row justify-between">
                  <Text className="text-sm text-neutral-600">Covered by deposit</Text>
                  <Text className="text-sm text-neutral-900">-{formatZar(plan.feeTransaction.depositAppliedCents)}</Text>
                </View>
              )}
              {plan.feeTransaction.balanceOwedCents > 0 && (
                <View className="flex-row justify-between">
                  <Text className="text-base font-semibold text-neutral-900">Balance owed</Text>
                  <Text className="text-base font-semibold text-neutral-900">{formatZar(plan.feeTransaction.balanceOwedCents)}</Text>
                </View>
              )}
            </>
          )}
          {plan.refundTransaction && (
            <View className="flex-row justify-between">
              <Text className="text-base font-semibold text-success-fg">Deposit refund</Text>
              <Text className="text-base font-semibold text-success-fg">{formatZar(plan.refundTransaction.amountCents)}</Text>
            </View>
          )}
          {!plan.feeTransaction && !plan.refundTransaction && (
            <Text className="text-sm text-neutral-500">Nothing owed, nothing to refund.</Text>
          )}

          {plan.feeTransaction && plan.feeTransaction.balanceOwedCents > 0 && (
            <View>
              <Text className="text-sm font-medium text-neutral-700">Collect balance via</Text>
              <View className="mt-xs flex-row gap-sm">
                {METHODS.map((m) => (
                  <Pressable
                    key={m.key}
                    onPress={() => setOwedMethod(m.key)}
                    className={`flex-1 items-center rounded-md py-sm ${owedMethod === m.key ? "bg-navy-500" : "bg-neutral-100"}`}
                    style={{ minHeight: tapTarget.web, justifyContent: "center" }}
                  >
                    <Text className={owedMethod === m.key ? "text-white" : "text-neutral-700"}>{m.label}</Text>
                  </Pressable>
                ))}
              </View>
              {owedMethod === "cash" && (
                <TextInput
                  value={owedTendered}
                  onChangeText={setOwedTendered}
                  placeholder={`Tendered (optional, exact = ${formatZar(plan.feeTransaction.balanceOwedCents)})`}
                  keyboardType="decimal-pad"
                  className="mt-xs rounded-md border border-neutral-300 px-sm py-sm"
                  style={{ minHeight: tapTarget.web }}
                />
              )}
            </View>
          )}

          {plan.refundTransaction && (
            <View>
              <Text className="text-sm font-medium text-neutral-700">Refund via</Text>
              <View className="mt-xs flex-row gap-sm">
                {METHODS.map((m) => (
                  <Pressable
                    key={m.key}
                    onPress={() => setRefundMethod(m.key)}
                    className={`flex-1 items-center rounded-md py-sm ${refundMethod === m.key ? "bg-navy-500" : "bg-neutral-100"}`}
                    style={{ minHeight: tapTarget.web, justifyContent: "center" }}
                  >
                    <Text className={refundMethod === m.key ? "text-white" : "text-neutral-700"}>{m.label}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          )}
        </View>
      )}

      {error && <Text className="mt-md text-sm text-danger-fg">{error}</Text>}

      <Pressable
        onPress={() => void handleComplete()}
        disabled={!plan || plan.kind !== "ok" || submitting}
        className="mt-lg items-center rounded-md bg-success-fg py-md disabled:opacity-40"
        style={{ minHeight: tapTarget.posPrimary, justifyContent: "center" }}
      >
        <Text className="text-lg font-semibold text-white">{submitting ? "Processing..." : "Complete return"}</Text>
      </Pressable>
    </FormScreen>
  );
}

function Counter({ label, value, onChange }: { readonly label: string; readonly value: number; readonly onChange: (v: number) => void }) {
  return (
    <View className="flex-row items-center justify-between">
      <Text className="text-sm text-neutral-700">{label}</Text>
      <View className="flex-row items-center gap-sm">
        <Pressable
          onPress={() => onChange(Math.max(0, value - 1))}
          style={{ width: 32, height: 32, alignItems: "center", justifyContent: "center" }}
          className="rounded-full bg-neutral-100"
        >
          <Text className="text-base font-medium">−</Text>
        </Pressable>
        <Text className="w-6 text-center text-sm font-medium tabular-nums">{value}</Text>
        <Pressable
          onPress={() => onChange(value + 1)}
          style={{ width: 32, height: 32, alignItems: "center", justifyContent: "center" }}
          className="rounded-full bg-neutral-100"
        >
          <Text className="text-base font-medium">+</Text>
        </Pressable>
      </View>
    </View>
  );
}

function TierPicker({
  tiers,
  selected,
  onSelect,
}: {
  readonly tiers: readonly DamageFeeTier[];
  readonly selected: string | null;
  readonly onSelect: (id: string) => void;
}) {
  if (tiers.length === 0) {
    return <Text className="text-xs text-warning-fg">No fee tier configured for this condition yet.</Text>;
  }
  return (
    <View className="flex-row flex-wrap gap-xs">
      {tiers.map((tier) => (
        <Pressable
          key={tier.id}
          onPress={() => onSelect(tier.id)}
          className={`rounded-md px-sm py-xs ${selected === tier.id ? "bg-navy-500" : "bg-neutral-100"}`}
        >
          <Text className={`text-xs ${selected === tier.id ? "text-white" : "text-neutral-700"}`}>{tier.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}
