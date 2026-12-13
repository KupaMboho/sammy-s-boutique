import { useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { tapTarget } from "@sammys/ui/tokens";
import { applyBasisPoints, formatZar, parseZarToCents } from "@sammys/core";
import type { Catalogue } from "../lib/catalogue/useCatalogue";
import { type OrderType, type OrderLineInput, createOrder } from "../lib/orders/createOrder";
import { CustomerPickerModal, type SelectedCustomer } from "./CustomerPickerModal";
import { InstitutionPickerModal, type SelectedInstitution } from "./InstitutionPickerModal";
import { FormScreen } from "./ListScreen";
import { DeliveryModal, type DeliveryCapture } from "./DeliveryModal";
import { DiscountModal } from "./DiscountModal";
import { ManagerApprovalModal } from "./ManagerApprovalModal";
import { buildReceiptStore } from "../lib/checkout/receiptStore";
import { loadOrderDocumentContext, loadBankAccounts } from "../lib/orders/orderLookup";
import { printOrderDocument, shareOrderDocument } from "../lib/orders/orderDocuments";
import { useStore } from "../lib/useStore";

/**
 * "Courier delivery" is gone as a kind of order.
 *
 * Sending a purchase is not a project the way a custom manufacture is — it is
 * something that happens to a sale. Raising an order to collect a fee and an
 * address for a gown already bought was ceremony, and it detached the money
 * from the sale it belonged to. Delivery is taken at checkout now.
 *
 * The enum value stays in the database and in OrderType: orders already raised
 * that way still have to read correctly in history.
 */
const ORDER_TYPES: { value: OrderType; label: string }[] = [
  { value: "custom_manufacture", label: "Custom manufacture" },
  { value: "institution_bulk", label: "Institution bulk" },
];


interface DraftLine {
  readonly key: string;
  readonly variantId: string | null;
  readonly description: string;
  readonly qty: number;
  readonly unitPriceCents: number;
}

function toDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}
function formatDisplayDate(date: Date): string {
  return date.toLocaleDateString("en-ZA", { timeZone: "Africa/Johannesburg", day: "2-digit", month: "short", year: "numeric" });
}
function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function NewOrderModal({
  storeId,
  staffId,
  catalogue,
  onClose,
  onDone,
}: {
  readonly storeId: string;
  readonly staffId: string;
  readonly catalogue: Catalogue;
  readonly onClose: () => void;
  readonly onDone: () => void;
}) {
  const [type, setType] = useState<OrderType | null>(null);
  const [customer, setCustomer] = useState<SelectedCustomer | null>(null);
  const [pickingCustomer, setPickingCustomer] = useState(false);
  const [institution, setInstitution] = useState<SelectedInstitution | null>(null);
  const [pickingInstitution, setPickingInstitution] = useState(false);

  const [lines, setLines] = useState<readonly DraftLine[]>([]);
  const [variantQuery, setVariantQuery] = useState("");
  const [lineDescription, setLineDescription] = useState("");
  const [lineVariantId, setLineVariantId] = useState<string | null>(null);
  const [lineQty, setLineQty] = useState("1");
  const [linePrice, setLinePrice] = useState("");
  const [lineError, setLineError] = useState<string | null>(null);

  const [depositPct, setDepositPct] = useState("");
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const [promisedDate, setPromisedDate] = useState(addDays(today, 14));

  // Same two adjustments the till has at checkout, for the same reasons: a
  // negotiated price on a bulk order, and a gown that has to be sent.
  const [authorisingDiscount, setAuthorisingDiscount] = useState(false);
  const [discountCents, setDiscountCents] = useState(0);
  const [approvedDiscount, setApprovedDiscount] = useState(false);
  const [addingDelivery, setAddingDelivery] = useState(false);
  const [delivery, setDelivery] = useState<DeliveryCapture | null>(null);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "card" | "eft" | "account">("cash");

  const [saving, setSaving] = useState(false);
  // Synchronous re-entrancy guard. `disabled={saving}` is React state and is not
  // visible within the same tick, so two fast taps both pass it — which on a
  // money path means the write happens twice. A ref flips immediately.
  const inFlight = useRef(false);
  const [error, setError] = useState<string | null>(null);
  // What was actually saved, not what the form still holds — the document must
  // describe the order on the device, and the form is about to be discarded.
  const [confirmed, setConfirmed] = useState<{
    orderId: string;
    reference: string;
    balanceDueCents: number;
    quoteTotalCents: number;
    subtotalCents: number;
    discountCents: number;
    deliveryCents: number;
    depositPaidCents: number;
    paymentTermsDays: number | null;
  } | null>(null);
  const [emitting, setEmitting] = useState<string | null>(null);
  const [docError, setDocError] = useState<string | null>(null);
  const store = useStore();

  /**
   * Reads the order back out of the local database rather than reassembling it
   * from form state, so the document says what was actually saved. Offline
   * throughout — the order is already on the device.
   */
  async function emitDocument(kind: "quotation" | "invoice", how: "print" | "share"): Promise<void> {
    if (!confirmed) return;
    setDocError(null);
    setEmitting(`${kind}-${how}`);
    try {
      const context = await loadOrderDocumentContext(confirmed.orderId);
      const bankAccounts = await loadBankAccounts(storeId);
      const input = {
        store: buildReceiptStore(store),
        reference: confirmed.reference,
        customerName: context.customerName,
        customerPhone: context.customerPhone,
        institution: context.institution,
        lines: context.lines,
        quoteTotalCents: confirmed.quoteTotalCents,
        subtotalCents: confirmed.subtotalCents,
        discountCents: confirmed.discountCents,
        deliveryCents: confirmed.deliveryCents,
        depositPaidCents: confirmed.depositPaidCents,
        paymentTermsDays: confirmed.paymentTermsDays,
        bankAccounts,
      };
      if (how === "print") await printOrderDocument(kind, input);
      else await shareOrderDocument(kind, input);
    } catch (error) {
      setDocError(error instanceof Error ? error.message : "Could not produce the document");
    } finally {
      setEmitting(null);
    }
  }

  const subtotalCents = lines.reduce((sum, l) => sum + l.qty * l.unitPriceCents, 0);
  const deliveryCents = delivery?.feeCents ?? 0;
  // A discount can never exceed the lines; createOrder refuses it too, but the
  // cashier should not be able to type a total the order will then reject.
  const appliedDiscountCents = Math.min(discountCents, subtotalCents);
  const quoteTotalCents = subtotalCents - appliedDiscountCents + deliveryCents;
  const depositPctBp = depositPct.trim() === "" ? null : Math.round(Number(depositPct) * 100);
  const depositAmountCents = depositPctBp !== null && Number.isFinite(depositPctBp) ? applyBasisPoints(quoteTotalCents, depositPctBp) : 0;

  const matchingVariants =
    variantQuery.trim().length === 0
      ? []
      : catalogue.variants
          .filter((v) => v.sale_price_cents !== null)
          .map((v) => ({ v, product: catalogue.products.find((p) => p.id === v.product_id) }))
          .filter(({ product }) => product?.name.toLowerCase().includes(variantQuery.trim().toLowerCase()))
          .slice(0, 10);

  /**
   * A variant with no price of its own leaves the price box empty rather than
   * prefilling "0.00". Hoods and doctoral gowns carry no base price by design —
   * they are priced by the institution's group list — and a prefilled zero
   * reads as a real figure the cashier has already agreed to.
   */
  function pickVariant(variantId: string, description: string, priceCents: number | null) {
    setLineVariantId(variantId);
    setLineDescription(description);
    setLinePrice(priceCents === null ? "" : (priceCents / 100).toFixed(2));
    setVariantQuery("");
  }

  function addLine() {
    const qty = Number.parseInt(lineQty, 10);
    if (!Number.isInteger(qty) || qty <= 0 || lineDescription.trim().length === 0) return;
    // An empty price box used to become R0.00. On a bulk order that is a gown
    // given away, recorded as if someone meant it. A price has to be typed.
    if (linePrice.trim() === "") {
      setLineError("Type a price for this line.");
      return;
    }
    let priceCents: number;
    try {
      priceCents = parseZarToCents(linePrice);
    } catch {
      setLineError("Write the price as 800.00.");
      return;
    }
    setLineError(null);
    setLines((prev) => [
      ...prev,
      { key: `${Date.now()}`, variantId: lineVariantId, description: lineDescription.trim(), qty, unitPriceCents: priceCents },
    ]);
    setLineDescription("");
    setLineVariantId(null);
    setLineQty("1");
    setLinePrice("");
  }

  function removeLine(key: string) {
    setLines((prev) => prev.filter((l) => l.key !== key));
  }

  const canSubmit =
    type !== null && lines.length > 0 && (type !== "institution_bulk" || institution !== null);

  async function handleSubmit() {
    if (!type) return;
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setError(null);
    try {
      const orderLines: OrderLineInput[] = lines.map((l) => ({
        variantId: l.variantId,
        description: l.description,
        qty: l.qty,
        unitPriceCents: l.unitPriceCents,
      }));

      const paymentCents = paymentAmount.trim() === "" ? 0 : parseZarToCents(paymentAmount);

      const result = await createOrder({
        storeId,
        staffId,
        customerId: customer?.id ?? null,
        institutionId: institution?.id ?? null,
        type,
        depositPctBp,
        paymentTermsDays: institution?.paymentTermsDays ?? null,
        promisedDate: toDateOnly(promisedDate),
        lines: orderLines,
        discountCents: appliedDiscountCents,
        delivery: delivery
          ? {
              provider: delivery.provider,
              feeCents: delivery.feeCents,
              destinationAddress: delivery.destinationAddress ?? "",
            }
          : undefined,
        initialPayment: paymentCents > 0 ? { amountCents: paymentCents, method: paymentMethod } : undefined,
      });

      setConfirmed({
        orderId: result.orderId,
        reference: result.reference,
        balanceDueCents: quoteTotalCents - paymentCents,
        quoteTotalCents,
        subtotalCents,
        discountCents: appliedDiscountCents,
        deliveryCents,
        depositPaidCents: paymentCents,
        paymentTermsDays: institution?.paymentTermsDays ?? null,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save this order");
    } finally {
      setSaving(false);
      inFlight.current = false;
    }
  }

  if (confirmed) {
    return (
      // The customer is still standing there. Handing them the quotation was a
      // trip back to Orders, a search for the order just made, and only then a
      // share — so the document is offered here, where it is wanted.
      <FormScreen title="Order confirmed" subtitle={confirmed.reference} onClose={onDone}>
        <Text className="text-center text-3xl font-bold text-success-fg">{confirmed.reference}</Text>
        <Text className="mt-md text-center text-base text-neutral-700">
          Balance due: {formatZar(Math.max(0, confirmed.balanceDueCents))}
        </Text>

        {(["quotation", "invoice"] as const).map((kind) => (
          <View key={kind} className="mt-lg">
            <Text className="text-sm font-medium text-neutral-700">
              {kind === "quotation" ? "Quotation" : "Invoice"}
            </Text>
            <View className="mt-xs flex-row gap-sm">
              <Pressable
                onPress={() => void emitDocument(kind, "print")}
                disabled={emitting !== null}
                className="flex-1 items-center justify-center rounded-md bg-navy-500 py-sm active:bg-navy-600 disabled:opacity-40"
                style={{ minHeight: tapTarget.pos }}
              >
                <Text className="text-base font-medium text-white">
                  {emitting === `${kind}-print` ? "Preparing..." : "Print"}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => void emitDocument(kind, "share")}
                disabled={emitting !== null}
                className="flex-1 items-center justify-center rounded-md border border-neutral-300 py-sm disabled:opacity-40"
                style={{ minHeight: tapTarget.pos }}
              >
                <Text className="text-base font-medium text-neutral-700">
                  {emitting === `${kind}-share` ? "Preparing..." : "Share"}
                </Text>
              </Pressable>
            </View>
          </View>
        ))}

        {/* A document that fails must never read as an order that failed. The
            order is saved and queued; this is only the paperwork. */}
        {docError !== null && <Text className="mt-md text-sm text-danger-fg">{docError}</Text>}

        <Pressable
          onPress={onDone}
          className="mt-xl items-center justify-center rounded-md bg-navy-500 py-md active:bg-navy-600"
          style={{ minHeight: tapTarget.posPrimary }}
        >
          <Text className="text-lg font-semibold text-white">Done — new sale</Text>
        </Pressable>
      </FormScreen>
    );
  }

  if (!type) {
    return (
      <FormScreen title="New order" onClose={onClose}>
        <Text className="mb-md text-sm text-neutral-600">What kind of order is this?</Text>
        <View className="gap-sm">
          {ORDER_TYPES.map((option) => (
            <Pressable
              key={option.value}
              onPress={() => setType(option.value)}
              className="items-center rounded-md border border-neutral-300 py-md active:bg-neutral-50"
              style={{ minHeight: tapTarget.posPrimary, justifyContent: "center" }}
            >
              <Text className="text-base font-medium text-neutral-900">{option.label}</Text>
            </Pressable>
          ))}
        </View>
      </FormScreen>
    );
  }

  return (
    <>
      <FormScreen
        title={ORDER_TYPES.find((o) => o.value === type)!.label}
        subtitle="New order"
        onClose={onClose}
        footer={
          <Pressable
            onPress={() => void handleSubmit()}
            disabled={!canSubmit || saving}
            className="items-center rounded-md bg-success-fg py-md disabled:opacity-40"
            style={{ minHeight: tapTarget.posPrimary, justifyContent: "center" }}
          >
            <Text className="text-lg font-semibold text-white">{saving ? "Saving..." : "Confirm order"}</Text>
          </Pressable>
        }
      >
        <>
          <Text className="text-sm font-medium text-neutral-700">Customer {type === "institution_bulk" ? "(optional contact)" : ""}</Text>
          {customer ? (
            <Pressable onPress={() => setPickingCustomer(true)} className="mt-xs rounded-md border border-neutral-200 px-md py-sm active:bg-neutral-50" style={{ minHeight: tapTarget.pos, justifyContent: "center" }}>
              <Text className="text-sm font-medium text-neutral-900">{customer.fullName}</Text>
              <Text className="text-xs text-neutral-500">{customer.phone} · tap to change</Text>
            </Pressable>
          ) : (
            <Pressable onPress={() => setPickingCustomer(true)} className="mt-xs items-center rounded-md bg-navy-500 py-sm active:bg-navy-600" style={{ minHeight: tapTarget.pos, justifyContent: "center" }}>
              <Text className="text-base font-medium text-white">Find or add customer</Text>
            </Pressable>
          )}

          {type === "institution_bulk" && (
            <>
              <Text className="mt-lg text-sm font-medium text-neutral-700">Institution</Text>
              {institution ? (
                <Pressable onPress={() => setPickingInstitution(true)} className="mt-xs rounded-md border border-neutral-200 px-md py-sm active:bg-neutral-50" style={{ minHeight: tapTarget.pos, justifyContent: "center" }}>
                  <Text className="text-sm font-medium text-neutral-900">{institution.name}</Text>
                  <Text className="text-xs text-neutral-500">{institution.paymentTermsDays}-day terms · tap to change</Text>
                </Pressable>
              ) : (
                <Pressable onPress={() => setPickingInstitution(true)} className="mt-xs items-center rounded-md bg-navy-500 py-sm active:bg-navy-600" style={{ minHeight: tapTarget.pos, justifyContent: "center" }}>
                  <Text className="text-base font-medium text-white">Find institution</Text>
                </Pressable>
              )}
            </>
          )}


          <Text className="mt-lg text-sm font-medium text-neutral-700">Promised date</Text>
          <View className="mt-xs flex-row items-center gap-sm">
            <Pressable onPress={() => setPromisedDate(addDays(promisedDate, -1))} disabled={toDateOnly(promisedDate) <= toDateOnly(today)} className="rounded-md bg-neutral-100 px-md py-sm active:bg-neutral-200 disabled:opacity-40" style={{ minHeight: tapTarget.web, justifyContent: "center" }}>
              <Text className="text-base font-medium text-neutral-700">−1 day</Text>
            </Pressable>
            <Text className="flex-1 text-center text-base font-semibold text-neutral-900">{formatDisplayDate(promisedDate)}</Text>
            <Pressable onPress={() => setPromisedDate(addDays(promisedDate, 1))} className="rounded-md bg-neutral-100 px-md py-sm active:bg-neutral-200" style={{ minHeight: tapTarget.web, justifyContent: "center" }}>
              <Text className="text-base font-medium text-neutral-700">+1 day</Text>
            </Pressable>
          </View>

          <Text className="mt-lg text-sm font-semibold text-neutral-900">Items</Text>
          {lines.map((line) => (
            <View key={line.key} className="mt-xs flex-row items-center justify-between rounded-md border border-neutral-100 px-sm py-xs">
              <Text className="flex-1 text-sm text-neutral-900">{line.description} × {line.qty}</Text>
              <Text className="mr-sm text-sm text-neutral-600">{formatZar(line.qty * line.unitPriceCents)}</Text>
              <Pressable onPress={() => removeLine(line.key)} style={{ minWidth: tapTarget.web, minHeight: tapTarget.web, alignItems: "center", justifyContent: "center" }}>
                <Text className="text-xs text-danger-fg">Remove</Text>
              </Pressable>
            </View>
          ))}

          <View className="mt-md rounded-md border border-neutral-200 p-sm">
            <Text className="text-xs font-medium uppercase text-neutral-500">Search catalogue</Text>
            <TextInput value={variantQuery} onChangeText={setVariantQuery} placeholder="Product name" className="mt-xs rounded-md border border-neutral-300 px-sm py-sm text-base" style={{ minHeight: 40 }} />
            {matchingVariants.map(({ v, product }) => (
              <Pressable
                key={v.id}
                onPress={() => pickVariant(v.id, `${product?.name}${v.size ? ` — ${v.size}` : ""}`, v.sale_price_cents)}
                className="mt-xs rounded-md border border-neutral-100 px-sm py-xs active:bg-neutral-50"
              >
                <Text className="text-sm text-neutral-900">
                  {product?.name}{v.size ? ` — ${v.size}` : ""} —{" "}
                  {v.sale_price_cents === null ? "no set price" : formatZar(v.sale_price_cents)}
                </Text>
              </Pressable>
            ))}

            <Text className="mt-md text-xs font-medium uppercase text-neutral-500">Line description</Text>
            <TextInput value={lineDescription} onChangeText={setLineDescription} placeholder="e.g. Custom gown, XL, navy" className="mt-xs rounded-md border border-neutral-300 px-sm py-sm text-base" style={{ minHeight: 40 }} />
            <View className="mt-xs flex-row gap-sm">
              <View className="flex-1">
                <Text className="text-xs font-medium uppercase text-neutral-500">Qty</Text>
                <TextInput value={lineQty} onChangeText={setLineQty} keyboardType="number-pad" className="mt-xs rounded-md border border-neutral-300 px-sm py-sm text-base" style={{ minHeight: 40 }} />
              </View>
              <View className="flex-1">
                <Text className="text-xs font-medium uppercase text-neutral-500">Unit price (R)</Text>
                <TextInput value={linePrice} onChangeText={(text) => { setLinePrice(text); setLineError(null); }} keyboardType="decimal-pad" className="mt-xs rounded-md border border-neutral-300 px-sm py-sm text-base" style={{ minHeight: 40 }} />
              </View>
            </View>
            {lineError !== null && <Text className="mt-xs text-xs text-danger-fg">{lineError}</Text>}
            <Pressable onPress={addLine} className="mt-sm items-center rounded-md bg-navy-500 py-sm active:bg-navy-600" style={{ minHeight: tapTarget.web, justifyContent: "center" }}>
              <Text className="text-sm font-medium text-white">Add line</Text>
            </Pressable>
          </View>

          {/* The same two adjustments as checkout, in the same order, so a
              cashier who knows one screen knows the other. */}
          <View className="mt-lg border-t border-neutral-100 pt-md">
            <View className="flex-row justify-between py-xs">
              <Text className="text-sm text-neutral-600">Subtotal</Text>
              <Text className="text-sm text-neutral-900">{formatZar(subtotalCents)}</Text>
            </View>

            <Pressable
              onPress={() => (appliedDiscountCents > 0 ? setDiscountCents(0) : setAuthorisingDiscount(true))}
              disabled={lines.length === 0}
              className="flex-row justify-between py-xs disabled:opacity-40"
              style={{ minHeight: tapTarget.web }}
            >
              <Text className="text-sm text-neutral-600">Take an amount off</Text>
              <Text className={`text-sm ${appliedDiscountCents > 0 ? "text-danger-fg" : "text-navy-500"}`}>
                {appliedDiscountCents > 0 ? `−${formatZar(appliedDiscountCents)} · remove` : "Manager approval"}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => (delivery ? setDelivery(null) : setAddingDelivery(true))}
              className="flex-row justify-between py-xs"
              style={{ minHeight: tapTarget.web }}
            >
              <Text className="text-sm text-neutral-600">Delivery</Text>
              <Text className={`text-sm ${deliveryCents > 0 ? "text-neutral-900" : "text-navy-500"}`}>
                {deliveryCents > 0 ? `${formatZar(deliveryCents)} · remove` : "Add"}
              </Text>
            </Pressable>

            <View className="mt-sm flex-row justify-between border-t border-neutral-100 pt-sm">
              <Text className="text-base font-semibold text-neutral-900">Quote total</Text>
              <Text className="text-lg font-bold text-neutral-900">{formatZar(quoteTotalCents)}</Text>
            </View>
          </View>

          <Text className="mt-lg text-sm font-medium text-neutral-700">Deposit (% of quote — OQ15, no default)</Text>
          <TextInput value={depositPct} onChangeText={setDepositPct} keyboardType="decimal-pad" placeholder="e.g. 50" className="mt-xs rounded-md border border-neutral-300 px-sm py-sm text-base" style={{ minHeight: tapTarget.web }} />
          {depositPctBp !== null && <Text className="mt-xs text-sm text-neutral-600">Deposit due: {formatZar(depositAmountCents)}</Text>}

          <Text className="mt-lg text-sm font-medium text-neutral-700">Payment taken now (optional)</Text>
          <TextInput value={paymentAmount} onChangeText={setPaymentAmount} keyboardType="decimal-pad" placeholder="0.00" className="mt-xs rounded-md border border-neutral-300 px-sm py-sm text-base" style={{ minHeight: tapTarget.web }} />
          <View className="mt-xs flex-row gap-xs">
            {(["cash", "card", "eft", "account"] as const).map((m) => (
              <Pressable key={m} onPress={() => setPaymentMethod(m)} className={`rounded-md border px-sm py-xs ${paymentMethod === m ? "border-navy-500 bg-navy-500" : "border-neutral-300"}`} style={{ minHeight: 36, justifyContent: "center" }}>
                <Text className={`text-xs font-medium capitalize ${paymentMethod === m ? "text-white" : "text-neutral-700"}`}>{m}</Text>
              </Pressable>
            ))}
          </View>

          {error && <Text className="mt-md text-sm text-danger-fg">{error}</Text>}
        </>
      </FormScreen>

      {/* PIN first, then the keypad — OQ26: a cashier must not be able to
          propose a figure and have it rubber-stamped, so the manager who
          approves is the one who types the amount. Same order as checkout. */}
      {authorisingDiscount && (
        <ManagerApprovalModal
          action="discount_above_threshold"
          onApproved={() => {
            setAuthorisingDiscount(false);
            setApprovedDiscount(true);
          }}
          onCancel={() => setAuthorisingDiscount(false)}
        />
      )}

      {approvedDiscount && (
        <DiscountModal
          subtotalCents={subtotalCents}
          onApply={(_input, amountCents) => {
            setDiscountCents(amountCents);
            setApprovedDiscount(false);
          }}
          onClose={() => setApprovedDiscount(false)}
        />
      )}

      {addingDelivery && (
        <DeliveryModal
          onAdd={(capture) => {
            setDelivery(capture);
            setAddingDelivery(false);
          }}
          onClose={() => setAddingDelivery(false)}
        />
      )}

      {pickingCustomer && (
        <CustomerPickerModal
          storeId={storeId}
          onSelect={(selected) => {
            setCustomer(selected);
            setPickingCustomer(false);
          }}
          onClose={() => setPickingCustomer(false)}
        />
      )}

      {pickingInstitution && (
        <InstitutionPickerModal
          storeId={storeId}
          onSelect={(selected) => {
            setInstitution(selected);
            setPickingInstitution(false);
          }}
          onClose={() => setPickingInstitution(false)}
        />
      )}
    </>
  );
}
