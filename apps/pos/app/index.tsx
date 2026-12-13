import { useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { IconRail, type RailAction } from "../components/IconRail";
import { SellHeader } from "../components/SellHeader";
import { type ReceiptData, applyFlatHireDeposit, checkCartAvailability } from "@sammys/core";
import { useIsTabletLayout } from "../lib/useBreakpoint";
import { useStaffSession } from "../lib/staffSession";
import { useThisDevice } from "../lib/useThisDevice";
import { useHirePolicy } from "../lib/hire/useHirePolicy";
import { useStore } from "../lib/useStore";
import { useShift } from "../lib/shift/useShift";
import { useCatalogue } from "../lib/catalogue/useCatalogue";
import { CartProvider, useCart } from "../lib/cart/CartContext";
import { completeSale } from "../lib/checkout/completeSale";
import { refundTransaction } from "../lib/checkout/refundTransaction";
import { hireCheckout } from "../lib/checkout/hireCheckout";
import { buildReceiptStore } from "../lib/checkout/receiptStore";
import { type ParkedSaleRow, listParkedSales, parkSale } from "../lib/cart/parkedSales";
import { logNoSale, type NoSaleReason } from "../lib/checkout/noSaleEvent";
import { StockInModal } from "../components/StockInModal";
import { StockOutModal } from "../components/StockOutModal";
import { NoSaleModal } from "../components/NoSaleModal";
import { OpenShiftScreen } from "../components/OpenShiftScreen";
import { CloseShiftScreen } from "../components/CloseShiftScreen";
import { CategoryTabs } from "../components/CategoryTabs";
import { ProductGrid } from "../components/ProductGrid";
import { CartPanel } from "../components/CartPanel";
import { CheckoutWorkspace, type CheckoutSubmission } from "../components/CheckoutWorkspace";
import { ReceiptActionsModal } from "../components/ReceiptActionsModal";
import { ReturnsSearchModal, type SelectedAgreement } from "../components/ReturnsSearchModal";
import { RefundsSearchModal } from "../components/RefundsSearchModal";
import { LayBuyModal } from "../components/LayBuyModal";
import { LayBuyStartedModal, type LayBuyStartedResult } from "../components/LayBuyStartedModal";
import { PrinterSettingsModal } from "../components/PrinterSettingsModal";
import { HireReturnModal } from "../components/HireReturnModal";
import { ParkedSalesModal } from "../components/ParkedSalesModal";
import { RecentSalesModal } from "../components/RecentSalesModal";
import { ReserveDetailsModal } from "../components/ReserveDetailsModal";
import { ReservationsSearchModal, type SelectedReservation } from "../components/ReservationsSearchModal";
import { ReservationDetailModal, type CollectedReservationLine } from "../components/ReservationDetailModal";
import { convertReservation } from "../lib/reservations/reservationActions";
import { OrdersHomeModal } from "../components/OrdersHomeModal";
import { NewOrderModal } from "../components/NewOrderModal";
import { OrderDetailModal } from "../components/OrderDetailModal";

export default function SellScreen() {
  const { active } = useStaffSession();
  const { shift, loading: shiftLoading, openShift, closeShift } = useShift(active?.id ?? null);

  if (shiftLoading) return null;
  if (!shift) return <OpenShiftScreen onOpen={openShift} />;

  return (
    <CartProvider>
      <SellScreenContent shiftId={shift.id} onCloseShift={closeShift} />
    </CartProvider>
  );
}

function SellScreenContent({
  shiftId,
  onCloseShift,
}: {
  readonly shiftId: string;
  readonly onCloseShift: ReturnType<typeof useShift>["closeShift"];
}) {
  const isTablet = useIsTabletLayout();
  // The status bar is translucent (expo-status-bar's Android default), so the
  // app draws behind it. Padding by the top inset keeps the header and the
  // icon rail clear of the notification bar instead of tucked under it.
  const insets = useSafeAreaInsets();
  const { active, lock } = useStaffSession();
  const device = useThisDevice();
  const { policy: hirePolicy } = useHirePolicy();
  const store = useStore();
  const { catalogue } = useCatalogue();
  const { lines, totals, discount, clear, replaceLines } = useCart();

  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [checkingOut, setCheckingOut] = useState(false);
  const [recordingNoSale, setRecordingNoSale] = useState(false);
  const [showingStockIn, setShowingStockIn] = useState(false);
  const [showingStockOut, setShowingStockOut] = useState(false);
  const [closingShift, setClosingShift] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [parkedSales, setParkedSales] = useState<readonly ParkedSaleRow[] | null>(null);
  const [showingRecentSales, setShowingRecentSales] = useState(false);
  const [showingReturnsSearch, setShowingReturnsSearch] = useState(false);
  const [showingRefunds, setShowingRefunds] = useState(false);
  const [showingPrinter, setShowingPrinter] = useState(false);
  const [returningAgreement, setReturningAgreement] = useState<SelectedAgreement | null>(null);
  const [reserving, setReserving] = useState(false);
  const [startingLayBuy, setStartingLayBuy] = useState(false);
  const [layBuyDone, setLayBuyDone] = useState<LayBuyStartedResult | null>(
    null,
  );
  const [showingReservationsSearch, setShowingReservationsSearch] = useState(false);
  const [selectedReservation, setSelectedReservation] = useState<SelectedReservation | null>(null);
  const [convertingReservationId, setConvertingReservationId] = useState<string | null>(null);
  const [showingOrdersHome, setShowingOrdersHome] = useState(false);
  const [addingOrder, setAddingOrder] = useState(false);
  const [viewingOrderId, setViewingOrderId] = useState<string | null>(null);

  const hasHireLines = lines.some((line) => line.kind === "hire");
  // One flat deposit for the whole hire agreement (ADR-011), not a sum of each
  // line's own deposit — see applyFlatHireDeposit. CheckoutWorkspace blocks a
  // hire outright when the policy hasn't synced, so this never silently
  // charges R0 for a hire that should carry a deposit (rule 2).
  const flatDepositCents = hasHireLines ? (hirePolicy?.default_deposit_cents ?? 0) : 0;
  const adjustedTotals = applyFlatHireDeposit(totals, flatDepositCents);

  // Compared against the synced stock mirror. A warning only — see
  // checkCartAvailability / BRIEF §5.2 on why this never blocks a sale.
  const stockWarnings = checkCartAvailability(
    lines
      // A fee line has no variant and no shelf, so it cannot be short.
      .filter((line): line is typeof line & { variantId: string } => line.variantId !== null)
      .map((line) => ({ variantId: line.variantId, description: line.description, qty: line.qty })),
    new Map(
      [...catalogue.stockByVariant.entries()].map(([variantId, level]) => [
        variantId,
        level.qty_on_hand - level.qty_reserved,
      ]),
    ),
  );

  function handleCheckoutPress() {
    setCheckingOut(true);
  }

  async function handlePark() {
    if (!device || !active) return;
    await parkSale(device.storeId, device.id, active.id, lines);
    clear();
  }

  async function handleShowParked() {
    setParkedSales(await listParkedSales());
  }

  async function handleNoSale(reason: NoSaleReason, note?: string) {
    if (!device || !active) return;
    await logNoSale(device.storeId, device.id, active.id, reason, note);
    setRecordingNoSale(false);
  }

  async function handleCheckoutSubmit({
    customer,
    faculty,
    hire,
    payments,
    exchangeReturn,
    delivery,
  }: CheckoutSubmission) {
    if (!device || !active) throw new Error("Not ready to sell yet");

    /**
     * An exchange is a refund plus a sale, not a third kind of transaction.
     *
     * The returned gown goes back on the shelf against the receipt it left on,
     * and the new one comes off — which a single netted transaction could not
     * express, because a line cannot carry a negative amount and stock has to
     * move in both directions.
     *
     * The cashier handles only the difference. Each transaction still records
     * its own full amount, and that is what makes the drawer reconcile:
     * expected cash is float + cash sales − cash refunds, so R800 in and
     * R1 300 out nets to the R500 that actually changed hands.
     *
     * The refund goes first. If it fails, nothing has been sold yet and the
     * cashier can retry; the other order would take money for goods while the
     * return went unrecorded.
     */
    // Money handed back has to leave by a real tender. `account` settles from
    // money already held — there is nothing on account in an exchange, and the
    // payment screen never offers it — so the first real tender is taken, with
    // cash as the fallback it always was.
    const tenderMethod: "cash" | "card" | "eft" =
      payments.find((p): p is { method: "cash" | "card" | "eft"; amountCents: number } => p.method !== "account")
        ?.method ?? "cash";
    if (exchangeReturn && exchangeReturn.lines.length > 0) {
      await refundTransaction({
        storeId: device.storeId,
        deviceId: device.id,
        shiftId,
        staffId: active.id,
        approvedByStaffId: active.id,
        reason: `Exchange against ${exchangeReturn.reference}`,
        originalTransactionId: exchangeReturn.originalTransactionId,
        lines: exchangeReturn.lines,
        method: tenderMethod,
      });
    }

    // With a return in play the cashier tendered only the difference, so the
    // sale's own payments are reconstructed at its full value.
    const salePayments =
      exchangeReturn && exchangeReturn.creditCents > 0
        ? [{ method: tenderMethod, amountCents: totals.totalCents }]
        : payments;

    const result =
      hire && customer
        ? await hireCheckout({
            storeId: device.storeId,
            deviceId: device.id,
            deviceCode: device.deviceCode,
            shiftId,
            staffId: active.id,
            totals,
            payments: salePayments,
            discount: discount ?? undefined,
            hire: {
              customerId: customer.id,
              institutionId: customer.institutionId ?? null,
              facultyId: faculty?.facultyId ?? null,
              resolvedColour: faculty?.resolvedColour ?? null,
              hirePolicyId: hire.hirePolicyId,
              collectionDate: hire.collectionDate,
              dueDate: hire.dueDate,
            },
            depositCents: flatDepositCents,
          })
        : await completeSale({
            storeId: device.storeId,
            deviceId: device.id,
            deviceCode: device.deviceCode,
            shiftId,
            staffId: active.id,
            totals,
            payments: salePayments,
            customerId: customer?.id ?? null,
            institutionId: customer?.institutionId ?? null,
            facultyId: faculty?.facultyId ?? null,
            resolvedColour: faculty?.resolvedColour ?? null,
            discount: discount ?? undefined,
            delivery: delivery ?? undefined,
          });

    if (convertingReservationId) {
      // The sale is already committed. If marking the reservation converted
      // fails, that must not surface as "the sale failed" — the cashier would
      // retry and ring it up twice. Worst case the hold stays active and is
      // released when it lapses, which is recoverable; a duplicate sale isn't.
      try {
        await convertReservation({
          reservationId: convertingReservationId,
          storeId: device.storeId,
          deviceId: device.id,
          staffId: active.id,
          transactionId: result.transactionId,
        });
      } catch {
        // Deliberately swallowed — see above.
      }
      setConvertingReservationId(null);
    }

    setReceipt({
      store: buildReceiptStore(store),
      deviceReference: result.deviceReference,
      serverInvoiceNo: null,
      occurredAt: new Date(result.occurredAt),
      cashierName: active.fullName,
      lines: totals.lines.map((line) => ({
        description: line.description,
        qty: line.qty,
        unitPriceCents: line.unitPriceCents,
        discountCents: line.discountCents,
        lineTotalCents: line.lineTotalCents,
      })),
      subtotalCents: totals.subtotalCents,
      discountCents: totals.discountCents,
      taxCents: totals.taxCents,
      totalCents: adjustedTotals.totalCents,
      payments: payments.map((payment) => ({
        method: payment.method,
        amountCents: payment.amountCents,
        tenderedCents: payment.tenderedCents ?? null,
        changeCents:
          payment.method === "cash" && payment.tenderedCents
            ? payment.tenderedCents - payment.amountCents
            : null,
      })),
      customer: customer
        ? { fullName: customer.fullName, phone: customer.phone, email: customer.email }
        : undefined,
      hire:
        hire && customer
          ? {
              customerName: customer.fullName,
              customerPhone: customer.phone,
              collectionDate: new Date(hire.collectionDate),
              dueDate: new Date(hire.dueDate),
              depositTotalCents: flatDepositCents,
            }
          : null,
    });
    setCheckingOut(false);
  }

  const railActions: RailAction[] = [
    { key: "sales", label: "Sales", icon: "receipt-outline", onPress: () => setShowingRecentSales(true) },
    { key: "parked", label: "Parked", icon: "pause-circle-outline", onPress: () => void handleShowParked() },
    { key: "returns", label: "Returns", icon: "arrow-undo-outline", onPress: () => setShowingReturnsSearch(true) },
    // Distinct from Returns, which is a hire coming back. This is money going
    // out on something that was bought.
    { key: "refunds", label: "Refunds", icon: "return-down-back-outline", onPress: () => setShowingRefunds(true) },
    {
      key: "reservations",
      label: "Reserved",
      icon: "calendar-outline",
      onPress: () => setShowingReservationsSearch(true),
    },
    { key: "orders", label: "Orders", icon: "cube-outline", onPress: () => setShowingOrdersHome(true) },
    { key: "stockin", label: "Stock in", icon: "download-outline", onPress: () => setShowingStockIn(true) },
    { key: "stockout", label: "Stock out", icon: "share-outline", onPress: () => setShowingStockOut(true) },
    { key: "nosale", label: "No sale", icon: "cash-outline", onPress: () => setRecordingNoSale(true), footer: true },
    { key: "shift", label: "Close", icon: "log-out-outline", onPress: () => setClosingShift(true), footer: true },
    { key: "printer", label: "Printer", icon: "print-outline", onPress: () => setShowingPrinter(true), footer: true },
    { key: "lock", label: "Lock", icon: "lock-closed-outline", onPress: lock, footer: true },
  ];

  return (
    <View className="flex-1 bg-neutral-50" style={{ paddingTop: insets.top }}>
      <View className={isTablet ? "flex-1 flex-row" : "flex-1 flex-col"}>
        {/* Tablet: a persistent rail down the side. Phone: the same actions as
            a scrolling strip below the header, where they don't cost the
            product grid any width (ADR-006). */}
        {isTablet && <IconRail actions={railActions} isTablet />}

        <View className="flex-1">
          <SellHeader
            storeName={store?.trading_name ?? "Sammy's Boutique"}
            staffName={active?.fullName}
            staffRole={active?.role}
            search={search}
            onSearchChange={setSearch}
            isTablet={isTablet}
          />
          {!isTablet && <IconRail actions={railActions} isTablet={false} />}
          <CategoryTabs categories={catalogue.categories} activeId={categoryId} onSelect={setCategoryId} />

          <View className={isTablet ? "flex-1 flex-row" : "flex-1 flex-col"}>
            <View className="flex-1">
              <ProductGrid catalogue={catalogue} categoryId={categoryId} searchQuery={search} />
            </View>
            <CartPanel
              isTablet={isTablet}
              onCheckout={handleCheckoutPress}
              onPark={() => void handlePark()}
              onReserve={() => setReserving(true)}
              onLayBuy={() => setStartingLayBuy(true)}
            />
          </View>
        </View>
      </View>

      {showingStockIn && <StockInModal onClose={() => setShowingStockIn(false)} />}
      {showingStockOut && <StockOutModal onClose={() => setShowingStockOut(false)} />}

      {recordingNoSale && (
        <NoSaleModal onConfirm={(reason, note) => void handleNoSale(reason, note)} onClose={() => setRecordingNoSale(false)} />
      )}

      {checkingOut && device && (
        <CheckoutWorkspace
          storeId={device.storeId}
          totals={totals}
          hasHireLines={hasHireLines}
          flatDepositCents={flatDepositCents}
          payableTotalCents={adjustedTotals.totalCents}
          stockWarnings={stockWarnings}
          onSubmit={handleCheckoutSubmit}
          onClose={() => setCheckingOut(false)}
        />
      )}

      {receipt && (
        <ReceiptActionsModal
          data={receipt}
          onDone={() => {
            setReceipt(null);
            clear();
          }}
        />
      )}

      {closingShift && (
        <CloseShiftScreen onClose={onCloseShift} onCancel={() => setClosingShift(false)} />
      )}

      {parkedSales && <ParkedSalesModal sales={parkedSales} onClose={() => setParkedSales(null)} />}

      {showingRecentSales && (
        <RecentSalesModal shiftId={shiftId} onClose={() => setShowingRecentSales(false)} />
      )}

      {showingPrinter && <PrinterSettingsModal onClose={() => setShowingPrinter(false)} />}

      {startingLayBuy && device && active && (
        <LayBuyModal
          storeId={device.storeId}
          deviceId={device.id}
          staffId={active.id}
          shiftId={shiftId}
          subtotalCents={totals.subtotalCents}
          lines={lines.map((line) => ({
            variantId: line.variantId,
            description: line.description,
            qty: line.qty,
            unitPriceCents: line.unitPriceCents,
          }))}
          onDone={(result) => {
            setStartingLayBuy(false);
            setLayBuyDone(result);
            // The gowns are held against the order now, so the cart is done
            // with them — leaving them would invite ringing the same items up
            // a second time.
            clear();
          }}
          onClose={() => setStartingLayBuy(false)}
        />
      )}

      {layBuyDone && (
        <LayBuyStartedModal
          result={layBuyDone}
          cashierName={active?.fullName ?? ""}
          onDone={() => setLayBuyDone(null)}
        />
      )}

      {showingRefunds && (
        <RefundsSearchModal shiftId={shiftId} onClose={() => setShowingRefunds(false)} />
      )}

      {showingReturnsSearch && (
        <ReturnsSearchModal
          onSelectAgreement={(selected) => {
            setReturningAgreement(selected);
            setShowingReturnsSearch(false);
          }}
          onClose={() => setShowingReturnsSearch(false)}
        />
      )}

      {returningAgreement && device && active && (
        <HireReturnModal
          selection={returningAgreement}
          storeId={device.storeId}
          deviceId={device.id}
          deviceCode={device.deviceCode}
          shiftId={shiftId}
          staffId={active.id}
          staffName={active.fullName}
          store={store}
          onClose={() => setReturningAgreement(null)}
          onCompleted={() => setReturningAgreement(null)}
        />
      )}

      {reserving && device && active && (
        <ReserveDetailsModal
          storeId={device.storeId}
          deviceId={device.id}
          staffId={active.id}
          cartLines={lines.filter(
            // Nothing to hold: a fee is money, not a garment on a shelf.
            (line): line is typeof line & { variantId: string } => line.variantId !== null,
          )}
          onClose={() => setReserving(false)}
          onDone={() => {
            setReserving(false);
            clear();
          }}
        />
      )}

      {showingReservationsSearch && device && active && (
        <ReservationsSearchModal
          storeId={device.storeId}
          deviceId={device.id}
          staffId={active.id}
          onSelectReservation={(selected) => {
            setSelectedReservation(selected);
            setShowingReservationsSearch(false);
          }}
          onClose={() => setShowingReservationsSearch(false)}
        />
      )}

      {selectedReservation && device && active && (
        <ReservationDetailModal
          selection={selectedReservation}
          storeId={device.storeId}
          deviceId={device.id}
          staffId={active.id}
          catalogue={catalogue}
          onClose={() => setSelectedReservation(null)}
          onCancelled={() => setSelectedReservation(null)}
          onCollect={(reservationId, collectedLines: readonly CollectedReservationLine[]) => {
            replaceLines(
              collectedLines.map((line) => ({
                key: `${line.variantId}-${Date.now()}`,
                variantId: line.variantId,
                description: line.description,
                qty: line.qty,
                unitPriceCents: line.unitPriceCents,
                kind: line.kind,
                depositCentsPerUnit: line.depositCentsPerUnit,
                discountCents: 0,
                taxRateBp: 0,
              })),
            );
            setConvertingReservationId(reservationId);
            setSelectedReservation(null);
          }}
        />
      )}

      {showingOrdersHome && (
        <OrdersHomeModal
          onNewOrder={() => {
            setShowingOrdersHome(false);
            setAddingOrder(true);
          }}
          onSelectOrder={(orderId) => {
            setShowingOrdersHome(false);
            setViewingOrderId(orderId);
          }}
          onClose={() => setShowingOrdersHome(false)}
        />
      )}

      {addingOrder && device && active && (
        <NewOrderModal
          storeId={device.storeId}
          staffId={active.id}
          catalogue={catalogue}
          onClose={() => setAddingOrder(false)}
          onDone={() => setAddingOrder(false)}
        />
      )}

      {viewingOrderId && device && active && (
        <OrderDetailModal
          orderId={viewingOrderId}
          deviceId={device.id}
          storeId={device.storeId}
          staffId={active.id}
          staffName={active.fullName}
          shiftId={shiftId}
          deviceCode={device.deviceCode}
          onClose={() => setViewingOrderId(null)}
        />
      )}
    </View>
  );
}
