import { useEffect, useMemo, useRef, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { Modal as RNModal, Pressable, ScrollView, Text, View } from "react-native";
import {
  type CartTotals,
  type DiscountInput,
  type TenderInput,
  type AvailabilityWarning,
  formatZar,
} from "@sammys/core";
import { colour, space, tapTarget } from "@sammys/ui/tokens";
import { useHirePolicy } from "../lib/hire/useHirePolicy";
import { useCart, type CartDelivery } from "../lib/cart/CartContext";
import { DiscountModal } from "./DiscountModal";
import { ManagerApprovalModal } from "./ManagerApprovalModal";
import { CustomerPickerModal, type SelectedCustomer } from "./CustomerPickerModal";
import { repriceLines, repriceSummary } from "@sammys/core";
import { PaymentStep } from "./PaymentScreen";
import { institutionQuoteLookup, priceReasonFor } from "../lib/catalogue/institutionPricing";
import { FacultyPickerModal, type SelectedFaculty } from "./FacultyPickerModal";
import { OtherChargeModal } from "./OtherChargeModal";
import { DeliveryModal } from "./DeliveryModal";
import { ExchangeReturnModal, type ExchangeReturn } from "./ExchangeReturnModal";
import { RegaliaReferencePanel } from "./RegaliaReferencePanel";

export interface CheckoutCustomer {
  readonly id: string;
  readonly fullName: string;
  /** Doubles as the WhatsApp number for sending the receipt. */
  readonly phone: string;
  readonly email: string | null;
  /** Drives the price and the regalia lookup; null for a walk-in. */
  readonly institutionId?: string | null;
  readonly institutionName?: string | null;
}

/** What the graduate is graduating in, and the colour that implies. */
export interface CheckoutFaculty {
  readonly facultyId: string | null;
  readonly facultyName: string | null;
  readonly resolvedColour: string | null;
}

export interface CheckoutSubmission {
  readonly customer: CheckoutCustomer | null;
  /** null for a pure sale. */
  readonly hire: {
    readonly hirePolicyId: string;
    /** When the customer actually takes the gown — not necessarily today. */
    readonly collectionDate: string;
    readonly dueDate: string;
  } | null;
  readonly payments: readonly TenderInput[];
  /** Null when nobody chose one — most sales. */
  readonly faculty: CheckoutFaculty | null;
  /**
   * Set when the customer handed something back as part of this sale.
   *
   * Committed as its own refund against the original receipt, so the returned
   * gown goes back on the shelf and the money out is attributable to the sale it
   * came from. The customer only ever hands over the difference.
   */
  readonly exchangeReturn: ExchangeReturn | null;
  /**
   * Set when the purchase is being sent.
   *
   * The fee is already a line on the sale — this is the courier and the
   * address, which the money cannot express and the shop needs in order to
   * actually send the parcel.
   */
  readonly delivery: CartDelivery | null;
}

type Step = "customer" | "hire" | "review" | "payment";

const STEP_LABEL: Record<Step, string> = {
  customer: "Customer",
  hire: "Hire details",
  review: "Review",
  payment: "Payment",
};

function toDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function formatDisplayDate(date: Date): string {
  return date.toLocaleDateString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

/**
 * One checkout workspace instead of a chain of unrelated dialogs.
 *
 * The step list is deliberately **adaptive**, not fixed. BRIEF §5.2 makes the
 * sell path the hot path ("optimise taps-to-complete above all else") and
 * graduation season is bursty, so a plain sale still goes straight to payment —
 * the payment step already shows what's being paid for, which is the review.
 * A hire genuinely needs more (who is taking it, when it's due back, what
 * deposit is held), so it gets customer → hire details → review → payment.
 * Making every sash sale walk a five-step wizard would be a real regression at
 * the counter, which is why the spec's fixed flow isn't copied literally.
 */
export function CheckoutWorkspace({
  storeId,
  totals,
  hasHireLines,
  flatDepositCents,
  payableTotalCents,
  stockWarnings,
  onSubmit,
  onClose,
}: {
  readonly storeId: string;
  readonly totals: CartTotals;
  readonly hasHireLines: boolean;
  readonly flatDepositCents: number;
  readonly payableTotalCents: number;
  readonly stockWarnings: readonly AvailabilityWarning[];
  readonly onSubmit: (submission: CheckoutSubmission) => Promise<void>;
  readonly onClose: () => void;
}) {
  const { policy, loading: policyLoading } = useHirePolicy();
  // delivery is cart state, not screen state: it describes a line in the cart and
  // has to outlive this screen being closed and reopened.
  const { discount, grossSubtotalCents, setDiscount, lines, replaceLines, addLine, removeLine, delivery, setDelivery } =
    useCart();

  // Every checkout gets customer → review → payment; a hire adds its own step
  // for dates and deposit. Customer is *required* for a hire (there has to be
  // someone to return to) but skippable for a sale, so a walk-in cash sale is
  // still quick — the step exists so a receipt can be sent and the sale
  // attributed, not to slow the counter down.
  const steps: Step[] = hasHireLines
    ? ["customer", "hire", "review", "payment"]
    : ["customer", "review", "payment"];

  const [stepIndex, setStepIndex] = useState(0);
  const [customer, setCustomer] = useState<CheckoutCustomer | null>(null);
  const [repriceNotice, setRepriceNotice] = useState<string | null>(null);
  /** Which list won and why — the "why this price?" staff get asked constantly. */
  const [priceReason, setPriceReason] = useState<string | null>(null);
  const [faculty, setFaculty] = useState<CheckoutFaculty | null>(null);
  const [pickingFaculty, setPickingFaculty] = useState(false);
  const [breakNotice, setBreakNotice] = useState<string | null>(null);
  /**
   * An ad-hoc charge takes the same route as a discount: a manager authorises
   * with a reason first, then types the figure. Both are money that no price
   * list decided, so the person who set the amount is the person who approved
   * it — the shape OQ26 settled for discounts, applied to its mirror image.
   */
  const [pickingReturn, setPickingReturn] = useState(false);
  const [exchangeReturn, setExchangeReturn] = useState<ExchangeReturn | null>(null);
  const [addingDelivery, setAddingDelivery] = useState(false);

  /** Takes the fee line out with the record, so the two cannot disagree. */
  function removeDelivery(): void {
    for (const line of lines) {
      if (line.kind === "fee" && line.feeKind === "delivery") removeLine(line.key);
    }
    setDelivery(null);
  }
  const [authorisingCharge, setAuthorisingCharge] = useState(false);
  const [chargeApproval, setChargeApproval] = useState<{ staffId: string; reason: string } | null>(null);

  /**
   * Quantity breaks are applied on the way into checkout, for everyone.
   *
   * They used to ride on the customer step, so a walk-in buying forty
   * pre-school gowns — who never picks a customer — was charged the
   * single-gown rate all the way through to the receipt. A bulk discount is a
   * property of the quantity, not of who is standing at the counter.
   *
   * Runs once per checkout. Re-running on every line change would fight the
   * customer reprice below, and the cart cannot change while this screen is up.
   */
  const appliedBreaks = useRef(false);
  useEffect(() => {
    if (appliedBreaks.current) return;
    appliedBreaks.current = true;
    void (async () => {
      const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" });
      const quoteFor = await institutionQuoteLookup(null, today);
      const result = repriceLines(lines, quoteFor);
      if (result.changes.length === 0) return;
      replaceLines(result.lines as typeof lines);
      setBreakNotice(repriceSummary(result, "this quantity"));
    })();
  }, [lines, replaceLines]);
  /**
   * What each line cost before an institution's rate was applied.
   *
   * Choosing a customer can lower a price already in the basket. Clearing that
   * customer has to put it back, and until now it did not: pick a Wits
   * graduate, watch the hood drop from R480 to R380, clear the customer because
   * they turned out to be a walk-in, and the walk-in was charged R380. The
   * cashier had no way to see it, because the only sign it had happened was a
   * notice that the clear button dismissed.
   */
  const [walkInPrices, setWalkInPrices] = useState<Map<string, { unit: number; deposit: number | undefined }>>(
    new Map(),
  );
  const [pickingCustomer, setPickingCustomer] = useState(false);
  // Paying for a hire and collecting it are not the same day. A graduate pays
  // today and picks the gown up the week of the ceremony, so the hire period
  // has to run from collection — counting it from the sale had them "overdue"
  // before they had the gown.
  //
  // Null means "not set by hand": the collection date falls back to today and
  // the due date to collection + the policy period, so the ordinary
  // same-day hire still needs no input at all.
  const [collectionDate, setCollectionDate] = useState<Date | null>(null);
  const [dueDate, setDueDate] = useState<Date | null>(null);
  const [agreed, setAgreed] = useState(false);
  // Discounts have no cashier allowance and no fixed amount (OQ26): a manager
  // authorises first, then enters the amount themselves. So the PIN comes
  // before the keypad, not after — a cashier can't propose a figure and have it
  // rubber-stamped, and the approver is whoever actually typed it.
  const [authorisingDiscount, setAuthorisingDiscount] = useState(false);
  const [discountApproval, setDiscountApproval] = useState<{ staffId: string; reason: string } | null>(null);

  function applyDiscount(input: DiscountInput, amountCents: number) {
    if (!discountApproval) return;
    setDiscount({
      input,
      amountCents,
      approvedByStaffId: discountApproval.staffId,
      reason: discountApproval.reason,
    });
    setDiscountApproval(null);
  }

  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);

  const step = steps[stepIndex]!;
  const effectiveCollectionDate = collectionDate ?? today;
  // The due date follows the collection date until someone sets it by hand;
  // after that it is theirs and moving the collection date must not silently
  // overwrite it.
  const effectiveDueDate =
    dueDate ?? (policy ? addDays(effectiveCollectionDate, policy.hire_period_days) : null);

  /**
   * Moving the collection date keeps the due date behind it.
   *
   * An untouched due date follows automatically, through the expression above.
   * A hand-set one is left alone — unless collection has been pushed past it,
   * which would mean a gown due back before it was handed over. That is not a
   * preference to respect; it is nonsense, so it is reset to the policy period
   * from the new collection date.
   */
  function changeCollectionDate(next: Date): void {
    setCollectionDate(next);
    if (dueDate !== null && policy && toDateOnly(dueDate) <= toDateOnly(next)) {
      setDueDate(addDays(next, policy.hire_period_days));
    }
  }

  function back() {
    if (stepIndex === 0) onClose();
    else setStepIndex(stepIndex - 1);
  }

  async function handlePayments(payments: readonly TenderInput[]) {
    await onSubmit({
      customer,
      faculty,
      exchangeReturn,
      delivery,
      hire:
        hasHireLines && policy && effectiveDueDate
          ? {
              hirePolicyId: policy.id,
              collectionDate: toDateOnly(effectiveCollectionDate),
              dueDate: toDateOnly(effectiveDueDate),
            }
          : null,
      payments,
    });
  }

  // A hire cannot proceed without a synced policy — the period, late fee and
  // deposit all come from it and must never be guessed (ADR-007, rule 2).
  const blockedOnPolicy = hasHireLines && !policyLoading && !policy;

  return (
    <RNModal animationType="slide" onRequestClose={back}>
      <View className="flex-1 bg-neutral-50">
        <View className="border-b border-neutral-200 bg-white px-md py-sm">
          <View className="flex-row items-center justify-between">
            <Pressable
              onPress={back}
              className="flex-row items-center"
              style={{ minHeight: tapTarget.web, justifyContent: "center" }}
            >
              <Ionicons name="chevron-back" size={20} color={colour.neutral[500]} />
              <Text className="ml-xs text-sm text-neutral-600">{stepIndex === 0 ? "Cart" : "Back"}</Text>
            </Pressable>
            <Text className="text-lg font-semibold text-neutral-900">{STEP_LABEL[step]}</Text>
            <Pressable
              onPress={onClose}
              style={{ minWidth: tapTarget.web, minHeight: tapTarget.web, alignItems: "center", justifyContent: "center" }}
            >
              <Ionicons name="close" size={20} color={colour.neutral[500]} />
            </Pressable>
          </View>

          {/* Only worth showing when there's actually more than one step. */}
          {steps.length > 1 && (
            <View className="mt-sm flex-row gap-xs">
              {steps.map((s, index) => (
                <View
                  key={s}
                  className={`h-1 flex-1 rounded-full ${index <= stepIndex ? "bg-navy-500" : "bg-neutral-200"}`}
                />
              ))}
            </View>
          )}
        </View>

        {blockedOnPolicy ? (
          <View className="flex-1 items-center justify-center p-lg">
            <Text className="text-base font-medium text-neutral-900">Hire policy not configured</Text>
            <Text className="mt-xs text-center text-sm text-neutral-500">
              A manager needs to set the hire policy (period, grace, late fee, deposit) in the admin portal before a
              hire can be rung up on this device.
            </Text>
          </View>
        ) : step === "customer" ? (
          <>
            {breakNotice && (
              <Text className="mb-md rounded-md bg-success-bg px-sm py-sm text-sm text-success-fg">{breakNotice}</Text>
            )}
            {repriceNotice && (
              <Text className="mb-md rounded-md bg-info-bg px-sm py-sm text-sm text-info-fg">{repriceNotice}</Text>
            )}
            {priceReason !== null && (
              // Named, not just applied. A cashier asked "why is it that price?"
              // should be able to answer without phoning the office.
              <Text className="mb-md text-xs text-neutral-500">Prices from: {priceReason}</Text>
            )}
          <CustomerStep
            customer={customer}
            required={hasHireLines}
            onPick={() => setPickingCustomer(true)}
            onClear={() => {
              // Restore only lines that are still in the basket and still at the
              // price the reprice set. One edited by hand since is left alone —
              // that was a deliberate figure, and overwriting it would be the
              // same silent change in the other direction.
              if (walkInPrices.size > 0) {
                const restored = lines.map((line) => {
                  const original = walkInPrices.get(line.key);
                  if (original === undefined || original.unit === line.unitPriceCents) return line;
                  return {
                    ...line,
                    unitPriceCents: original.unit,
                    ...(original.deposit === undefined ? {} : { depositCentsPerUnit: original.deposit }),
                  };
                });
                replaceLines(restored as typeof lines);
                setWalkInPrices(new Map());
              }
              setCustomer(null);
              setRepriceNotice(null);
              setPriceReason(null);
              // The faculty belonged to that customer's institution. Keeping it
              // would attach one institution's faculty to another's graduate.
              setFaculty(null);
            }}
            onContinue={() => setStepIndex(stepIndex + 1)}
          />
          {customer?.institutionId != null && (
            <View className="mt-md rounded-md border border-neutral-200 px-md py-sm">
              <Text className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                Faculty (optional)
              </Text>
              {faculty === null ? (
                <Pressable
                  onPress={() => setPickingFaculty(true)}
                  style={{ minHeight: tapTarget.web, justifyContent: "center" }}
                >
                  <Text className="text-sm text-navy-700">Choose a faculty to record its colour</Text>
                </Pressable>
              ) : (
                <View className="flex-row items-center justify-between" style={{ minHeight: tapTarget.web }}>
                  <View className="flex-1">
                    <Text className="text-sm text-neutral-900">{faculty.facultyName ?? "Colour entered by hand"}</Text>
                    {/* Read-only: the colour follows the faculty, and is stored
                        as it stands today so a later correction cannot rewrite
                        what this gown was made in. */}
                    <Text className="text-xs text-neutral-500">{faculty.resolvedColour ?? "no colour recorded"}</Text>
                  </View>
                  <Pressable onPress={() => setFaculty(null)} style={{ minHeight: tapTarget.web, justifyContent: "center" }}>
                    <Text className="text-xs text-danger-fg">Clear</Text>
                  </Pressable>
                </View>
              )}
            </View>
          )}
          {customer?.institutionId != null && (
            <RegaliaReferencePanel
              institutionId={customer.institutionId}
              institutionName={customer.institutionName ?? "this institution"}
            />
          )}
          </>
        ) : step === "hire" ? (
          <HireStep
            collectionDate={effectiveCollectionDate}
            onCollectionDateChange={changeCollectionDate}
            dueDate={effectiveDueDate}
            today={today}
            depositCents={flatDepositCents}
            agreed={agreed}
            onAgreedChange={setAgreed}
            onDueDateChange={setDueDate}
            onContinue={() => setStepIndex(stepIndex + 1)}
          />
        ) : step === "review" ? (
          <ReviewStep
            totals={totals}
            customer={customer}
            collectionDate={effectiveCollectionDate}
            dueDate={effectiveDueDate}
            depositCents={flatDepositCents}
            payableTotalCents={payableTotalCents}
            stockWarnings={stockWarnings}
            onEditDiscount={() => (discount ? setDiscount(null) : setAuthorisingDiscount(true))}
            onAddOtherCharge={() => setAuthorisingCharge(true)}
            onEditDelivery={() => (delivery ? removeDelivery() : setAddingDelivery(true))}
            deliveryFeeCents={delivery?.feeCents ?? 0}
            onEditReturn={() => (exchangeReturn ? setExchangeReturn(null) : setPickingReturn(true))}
            returnCreditCents={exchangeReturn?.creditCents ?? 0}
            onContinue={() => setStepIndex(stepIndex + 1)}
          />
        ) : (
          <PaymentStep
            lines={totals.lines.map((line) => ({
              description: line.description,
              qty: line.qty,
              lineTotalCents: line.lineTotalCents,
            }))}
            subtotalCents={totals.subtotalCents}
            taxCents={totals.taxCents}
            depositCents={flatDepositCents}
            // The cashier collects (or hands back) only the difference. The two
            // transactions still carry their full amounts underneath, which is
            // what makes the drawer reconcile: a R1 300 refund out and a R800
            // sale in nets to the R500 that physically moved.
            totalCents={Math.max(0, payableTotalCents - (exchangeReturn?.creditCents ?? 0))}
            onComplete={handlePayments}
          />
        )}
      </View>

      {authorisingDiscount && (
        <ManagerApprovalModal
          action="discount_above_threshold"
          onApproved={(approverStaffId, reason) => {
            setDiscountApproval({ staffId: approverStaffId, reason });
            setAuthorisingDiscount(false);
          }}
          onCancel={() => setAuthorisingDiscount(false)}
        />
      )}

      {pickingReturn && (
        <ExchangeReturnModal
          onConfirm={(result) => {
            setExchangeReturn(result);
            setPickingReturn(false);
          }}
          onClose={() => setPickingReturn(false)}
        />
      )}

      {authorisingCharge && (
        <ManagerApprovalModal
          action="price_override"
          onApproved={(approverStaffId, reason) => {
            setChargeApproval({ staffId: approverStaffId, reason });
            setAuthorisingCharge(false);
          }}
          onCancel={() => setAuthorisingCharge(false)}
        />
      )}

      {addingDelivery && (
        <DeliveryModal
          onAdd={(capture) => {
            // The money is a line on the sale; the courier and address travel
            // separately to the delivery record, which the line cannot carry.
            addLine({
              variantId: null,
              description:
                capture.destinationAddress === null
                  ? "Delivery"
                  : `Delivery — ${capture.destinationAddress}`,
              qty: 1,
              unitPriceCents: capture.feeCents,
              kind: "fee",
              feeKind: "delivery",
            });
            setDelivery(capture);
            setAddingDelivery(false);
          }}
          onClose={() => setAddingDelivery(false)}
        />
      )}

      {chargeApproval && (
        <OtherChargeModal
          reason={chargeApproval.reason}
          onAdd={({ amountCents, description }) => {
            addLine({
              variantId: null,
              description,
              qty: 1,
              unitPriceCents: amountCents,
              kind: "fee",
              feeKind: "other",
            });
            setChargeApproval(null);
          }}
          onClose={() => setChargeApproval(null)}
        />
      )}

      {discountApproval && (
        <DiscountModal
          subtotalCents={grossSubtotalCents}
          onApply={applyDiscount}
          onClose={() => setDiscountApproval(null)}
        />
      )}

      {pickingFaculty && customer?.institutionId != null && (
        <FacultyPickerModal
          institutionId={customer.institutionId}
          institutionName={customer.institutionName ?? "this institution"}
          onSelect={(selected: SelectedFaculty) => {
            setFaculty({
              facultyId: selected.id,
              facultyName: selected.name,
              resolvedColour: selected.colour,
            });
            setPickingFaculty(false);
          }}
          onClose={() => setPickingFaculty(false)}
        />
      )}

      {pickingCustomer && (
        <CustomerPickerModal
          storeId={storeId}
          onSelect={(selected: SelectedCustomer) => {
            // The one point where a price already in the basket may legitimately
            // move: an institution's negotiated rate can only be applied once we
            // know who is buying (ADR-016). Never silently — the cashier is told,
            // because a total that shifts unexplained is a phone call to the
            // office.
            void (async () => {
              const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" });
              const quoteFor = await institutionQuoteLookup(selected.institutionId, today);
              const result = repriceLines(lines, quoteFor);
              if (result.changes.length > 0) {
                setWalkInPrices(
                  new Map(
                    lines.map((line) => [
                      line.key,
                      { unit: line.unitPriceCents, deposit: line.depositCentsPerUnit },
                    ]),
                  ),
                );
                replaceLines(result.lines as typeof lines);
                setRepriceNotice(repriceSummary(result, selected.fullName));
              } else {
                setWalkInPrices(new Map());
                setRepriceNotice(null);
              }
              setPriceReason(await priceReasonFor(selected.institutionId, today));
              setFaculty(null);
            })();
            setCustomer({
              id: selected.id,
              fullName: selected.fullName,
              phone: selected.phone,
              email: selected.email,
              institutionId: selected.institutionId,
              institutionName: selected.institutionName ?? null,
            });
            setPickingCustomer(false);
          }}
          onClose={() => setPickingCustomer(false)}
        />
      )}
    </RNModal>
  );
}

function CustomerStep({
  customer,
  required,
  onPick,
  onClear,
  onContinue,
}: {
  readonly customer: CheckoutCustomer | null;
  readonly required: boolean;
  readonly onPick: () => void;
  readonly onClear: () => void;
  readonly onContinue: () => void;
}) {
  return (
    <>
      <ScrollView className="flex-1" contentContainerStyle={{ padding: space.md }}>
        <Text className="text-sm text-neutral-600">
          {required
            ? "A hire needs someone to return to — phone number is how you'll find them again."
            : "Optional for a sale. Add one to send the receipt by WhatsApp or email, or skip for a walk-in."}
        </Text>
        {customer ? (
          <>
            <Pressable
              onPress={onPick}
              className="mt-md rounded-lg border border-neutral-200 bg-white p-md active:bg-neutral-50"
              style={{ minHeight: tapTarget.pos }}
            >
              <Text className="text-base font-medium text-neutral-900">{customer.fullName}</Text>
              <Text className="text-sm text-neutral-500">
                {customer.phone}
                {customer.email ? ` · ${customer.email}` : ""} · tap to change
              </Text>
            </Pressable>
            {!required && (
              <Pressable onPress={onClear} className="mt-sm" style={{ minHeight: tapTarget.web, justifyContent: "center" }}>
                <Text className="text-sm text-neutral-500">Remove customer</Text>
              </Pressable>
            )}
          </>
        ) : (
          <Pressable
            onPress={onPick}
            className="mt-md items-center rounded-md bg-navy-500 active:bg-navy-600"
            style={{ minHeight: tapTarget.posPrimary, justifyContent: "center" }}
          >
            <Text className="text-base font-medium text-white">Find or add customer</Text>
          </Pressable>
        )}
      </ScrollView>
      <StepFooter
        label={customer || required ? "Continue" : "Skip — walk-in"}
        disabled={required && !customer}
        onPress={onContinue}
      />
    </>
  );
}

function HireStep({
  collectionDate,
  onCollectionDateChange,
  dueDate,
  today,
  depositCents,
  agreed,
  onAgreedChange,
  onDueDateChange,
  onContinue,
}: {
  readonly collectionDate: Date;
  readonly onCollectionDateChange: (value: Date) => void;
  readonly dueDate: Date | null;
  readonly today: Date;
  readonly depositCents: number;
  readonly agreed: boolean;
  readonly onAgreedChange: (value: boolean) => void;
  readonly onDueDateChange: (value: Date) => void;
  readonly onContinue: () => void;
}) {
  return (
    <>
      <ScrollView className="flex-1" contentContainerStyle={{ padding: space.md }}>
        {/* Collection first, because the hire period runs from it. Paying today
            and collecting the week of the ceremony is normal, and counting the
            period from the sale made those customers overdue before they had
            the gown. */}
        <Text className="text-sm font-medium text-neutral-700">Collect on</Text>
        <View className="mt-xs flex-row items-center gap-sm">
          <Pressable
            onPress={() => onCollectionDateChange(addDays(collectionDate, -1))}
            disabled={toDateOnly(collectionDate) <= toDateOnly(today)}
            className="rounded-md bg-neutral-100 px-md active:bg-neutral-200 disabled:opacity-40"
            style={{ minHeight: tapTarget.web, justifyContent: "center" }}
          >
            <Text className="text-base font-medium text-neutral-700">−1 day</Text>
          </Pressable>
          <Text className="flex-1 text-center text-base font-semibold text-neutral-900">
            {formatDisplayDate(collectionDate)}
            {toDateOnly(collectionDate) === toDateOnly(today) ? " · today" : ""}
          </Text>
          <Pressable
            onPress={() => onCollectionDateChange(addDays(collectionDate, 1))}
            className="rounded-md bg-neutral-100 px-md active:bg-neutral-200"
            style={{ minHeight: tapTarget.web, justifyContent: "center" }}
          >
            <Text className="text-base font-medium text-neutral-700">+1 day</Text>
          </Pressable>
        </View>

        <Text className="mt-lg text-sm font-medium text-neutral-700">Due back</Text>
        <View className="mt-xs flex-row items-center gap-sm">
          <Pressable
            onPress={() => dueDate && onDueDateChange(addDays(dueDate, -1))}
            disabled={!dueDate || toDateOnly(dueDate) <= toDateOnly(collectionDate)}
            className="rounded-md bg-neutral-100 px-md active:bg-neutral-200 disabled:opacity-40"
            style={{ minHeight: tapTarget.web, justifyContent: "center" }}
          >
            <Text className="text-base font-medium text-neutral-700">−1 day</Text>
          </Pressable>
          <Text className="flex-1 text-center text-base font-semibold text-neutral-900">
            {dueDate ? formatDisplayDate(dueDate) : "—"}
          </Text>
          <Pressable
            onPress={() => dueDate && onDueDateChange(addDays(dueDate, 1))}
            className="rounded-md bg-neutral-100 px-md active:bg-neutral-200"
            style={{ minHeight: tapTarget.web, justifyContent: "center" }}
          >
            <Text className="text-base font-medium text-neutral-700">+1 day</Text>
          </Pressable>
        </View>

        <View className="mt-lg rounded-lg border border-navy-100 bg-navy-50 p-md">
          <View className="flex-row items-center justify-between">
            <Text className="text-sm font-medium text-navy-700">Refundable deposit</Text>
            <Text className="text-lg font-semibold text-navy-700">{formatZar(depositCents)}</Text>
          </View>
          <Text className="mt-xs text-xs text-navy-700">
            Held against the whole hire, not per item. Returned in full when everything comes back on time and
            undamaged — it is not part of the sale.
          </Text>
        </View>

        <Pressable onPress={() => onAgreedChange(!agreed)} className="mt-lg flex-row items-center gap-sm" style={{ minHeight: tapTarget.web }}>
          <View
            className={`items-center justify-center rounded border ${agreed ? "border-navy-500 bg-navy-500" : "border-neutral-300 bg-white"}`}
            style={{ width: 24, height: 24 }}
          >
            {agreed && <Text className="text-xs font-bold text-white">✓</Text>}
          </View>
          <Text className="flex-1 text-sm text-neutral-700">
            Customer has agreed to the hire terms and the return date above.
          </Text>
        </Pressable>
      </ScrollView>
      <StepFooter label="Continue" disabled={!dueDate || !agreed} onPress={onContinue} />
    </>
  );
}

function ReviewStep({
  totals,
  customer,
  collectionDate,
  dueDate,
  depositCents,
  payableTotalCents,
  stockWarnings,
  onEditDiscount,
  onAddOtherCharge,
  onEditDelivery,
  deliveryFeeCents,
  onEditReturn,
  returnCreditCents,
  onContinue,
}: {
  readonly totals: CartTotals;
  readonly customer: CheckoutCustomer | null;
  readonly collectionDate: Date;
  readonly dueDate: Date | null;
  readonly depositCents: number;
  readonly payableTotalCents: number;
  readonly stockWarnings: readonly AvailabilityWarning[];
  readonly onEditDiscount: () => void;
  readonly onAddOtherCharge: () => void;
  readonly onEditDelivery: () => void;
  readonly deliveryFeeCents: number;
  readonly onEditReturn: () => void;
  readonly returnCreditCents: number;
  readonly onContinue: () => void;
}) {
  return (
    <>
      <ScrollView className="flex-1" contentContainerStyle={{ padding: space.md }}>
        <StockWarningBanner warnings={stockWarnings} />
        <View className="rounded-lg bg-white p-md">
          {totals.lines.map((line, index) => (
            <View key={index} className="flex-row items-center justify-between py-xs">
              <View className="flex-1 pr-sm">
                <Text className="text-sm text-neutral-900" numberOfLines={1}>
                  {line.description}
                </Text>
                <Text className="text-xs uppercase text-neutral-500">
                  {line.kind === "hire" ? "Hire" : "Sale"} · {line.qty} × {formatZar(line.unitPriceCents)}
                </Text>
              </View>
              <Text className="text-sm text-neutral-900">{formatZar(line.lineTotalCents)}</Text>
            </View>
          ))}
        </View>

        <View className="mt-md rounded-lg bg-white p-md">
          <Row label="Subtotal" value={formatZar(totals.subtotalCents)} />
          <Pressable onPress={onEditDiscount} className="flex-row justify-between py-xs" style={{ minHeight: tapTarget.web }}>
            {/* "Manager discount" read as a promotion, so the one tool for
                taking money off a sale — a marked hem, goodwill, rounding to
                what the customer has — was not recognised as such and was
                reported missing. Same mechanism, named for what it does. */}
            <Text className="text-sm text-neutral-600">Take an amount off</Text>
            <Text className={`text-sm ${totals.discountCents > 0 ? "text-danger-fg" : "text-navy-500"}`}>
              {totals.discountCents > 0 ? `−${formatZar(totals.discountCents)} · remove` : "Manager approval"}
            </Text>
          </Pressable>
          <Pressable
            onPress={onEditDelivery}
            className="flex-row justify-between py-xs"
            style={{ minHeight: tapTarget.web }}
          >
            <Text className="text-sm text-neutral-600">Delivery</Text>
            <Text className={`text-sm ${deliveryFeeCents > 0 ? "text-neutral-900" : "text-navy-500"}`}>
              {deliveryFeeCents > 0 ? `${formatZar(deliveryFeeCents)} · remove` : "Add"}
            </Text>
          </Pressable>
          <Pressable
            onPress={onAddOtherCharge}
            className="flex-row justify-between py-xs"
            style={{ minHeight: tapTarget.web }}
          >
            <Text className="text-sm text-neutral-600">Other charge</Text>
            <Text className="text-sm text-navy-500">Add</Text>
          </Pressable>
          <Pressable
            onPress={onEditReturn}
            className="flex-row justify-between py-xs"
            style={{ minHeight: tapTarget.web }}
          >
            <Text className="text-sm text-neutral-600">Returning an item</Text>
            <Text className={`text-sm ${returnCreditCents > 0 ? "text-success-fg" : "text-navy-500"}`}>
              {returnCreditCents > 0 ? `−${formatZar(returnCreditCents)} · remove` : "Find the sale"}
            </Text>
          </Pressable>
          {totals.taxCents > 0 && <Row label="Tax" value={formatZar(totals.taxCents)} />}
          {depositCents > 0 && <Row label="Refundable deposit" value={formatZar(depositCents)} />}
          {/* The net, in whichever direction it falls. A cashier holding a gown
              and a card machine needs one number: what changes hands now. */}
          <View className="mt-sm flex-row justify-between border-t border-neutral-100 pt-sm">
            <Text className="text-lg font-semibold text-neutral-900">
              {payableTotalCents - returnCreditCents < 0 ? "Give the customer" : "Total due"}
            </Text>
            <Text
              className={`text-2xl font-bold ${
                payableTotalCents - returnCreditCents < 0 ? "text-success-fg" : "text-neutral-900"
              }`}
            >
              {formatZar(Math.abs(payableTotalCents - returnCreditCents))}
            </Text>
          </View>
        </View>

        {(customer || dueDate) && (
          <View className="mt-md rounded-lg bg-white p-md">
            {customer && <Row label="Customer" value={customer.fullName} />}
            {dueDate && <Row label="Collect on" value={formatDisplayDate(collectionDate)} />}
            {dueDate && <Row label="Due back" value={formatDisplayDate(dueDate)} />}
          </View>
        )}
      </ScrollView>
      <StepFooter label="Continue to payment" onPress={onContinue} />
    </>
  );
}

function Row({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <View className="flex-row justify-between py-xs">
      <Text className="text-sm text-neutral-600">{label}</Text>
      <Text className="text-sm text-neutral-900">{value}</Text>
    </View>
  );
}

function StepFooter({
  label,
  disabled,
  onPress,
}: {
  readonly label: string;
  readonly disabled?: boolean;
  readonly onPress: () => void;
}) {
  return (
    <View className="border-t border-neutral-200 bg-white p-md">
      <Pressable
        onPress={onPress}
        disabled={disabled}
        className="items-center rounded-md bg-navy-500 active:bg-navy-600 disabled:opacity-40"
        style={{ minHeight: tapTarget.posPrimary, justifyContent: "center" }}
      >
        <Text className="text-lg font-semibold text-white">{label}</Text>
      </Pressable>
    </View>
  );
}

/**
 * A warning, not a blocker — BRIEF §5.2 accepts oversell at the counter rather
 * than refusing a sale over a stock figure that may just be stale since the
 * last sync. The cashier can look at the shelf; the app can't.
 */
function StockWarningBanner({ warnings }: { readonly warnings: readonly AvailabilityWarning[] }) {
  if (warnings.length === 0) return null;
  return (
    <View className="mb-md rounded-lg border border-warning-border bg-warning-bg p-md">
      <Text className="text-sm font-medium text-warning-fg">Check the shelf before continuing</Text>
      {warnings.map((warning) => (
        <Text key={warning.variantId} className="mt-xs text-xs text-warning-fg">
          {warning.description}: selling {warning.requestedQty}, records show {warning.availableQty} on hand.
        </Text>
      ))}
    </View>
  );
}
