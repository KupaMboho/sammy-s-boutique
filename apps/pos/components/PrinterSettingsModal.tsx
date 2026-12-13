import { useCallback, useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { tapTarget } from "@sammys/ui/tokens";
import { renderReceiptEscPos } from "@sammys/core";
import { EmptyState, FormScreen } from "./ListScreen";
import { isBluetoothOn, isPrintingSupported, listPairedPrinters, printBytes, type PairedPrinter } from "../lib/printing/transport";
import { loadSelectedPrinter, saveSelectedPrinter } from "../lib/printing/selectedPrinter";
import { flushPrintQueue, pendingPrints, type PendingPrint } from "../lib/printing/printQueue";
import { buildReceiptStore } from "../lib/checkout/receiptStore";
import { useStore } from "../lib/useStore";

/**
 * Choosing this tablet's receipt printer.
 *
 * Only lists printers already paired in Android Settings. Pairing is the OS's
 * job and it does it well — rebuilding it here would mean scanning, which costs
 * two more permissions (one of them location) for something the tablet is set
 * up with once and never again.
 */
export function PrinterSettingsModal({ onClose }: { readonly onClose: () => void }) {
  const store = useStore();
  const [printers, setPrinters] = useState<readonly PairedPrinter[] | null>(null);
  const [selected, setSelected] = useState<{ address: string; name: string } | null>(null);
  const [bluetoothOff, setBluetoothOff] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<readonly PendingPrint[]>([]);

  const supported = isPrintingSupported();

  const load = useCallback(async () => {
    setSelected(await loadSelectedPrinter());
    setPending(await pendingPrints());
    if (!supported) {
      setPrinters([]);
      return;
    }
    setBluetoothOff(!(await isBluetoothOn()));
    try {
      setPrinters(await listPairedPrinters());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read paired devices");
      setPrinters([]);
    }
  }, [supported]);

  useEffect(() => {
    void load();
  }, [load]);

  async function choose(printer: PairedPrinter): Promise<void> {
    await saveSelectedPrinter(printer);
    setSelected(printer);
    setMessage(`Receipts will print to ${printer.name}.`);
    // Choosing a printer is one of the two moments it is known to be
    // reachable, so anything waiting goes out now rather than sitting there.
    void flushWaiting();
  }

  async function flushWaiting(): Promise<void> {
    setBusy(true);
    try {
      const { printed, remaining } = await flushPrintQueue();
      setPending(await pendingPrints());
      if (printed > 0) {
        setMessage(`Printed ${printed} waiting receipt${printed === 1 ? "" : "s"}.`);
      }
      if (remaining > 0 && printed === 0) {
        setError("The printer did not answer. The receipts are still waiting.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function testPrint(): Promise<void> {
    if (!selected) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      // A real receipt, not a "hello world": the point is to prove the paper
      // width, the character folding and the totals column are right on this
      // printer, and a test that skips them proves none of it.
      await printBytes(selected.address, renderReceiptEscPos(sampleReceipt(buildReceiptStore(store))));
      setMessage("Test receipt sent. Check the paper — if nothing came out, the printer may be asleep or out of paper.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not print");
    } finally {
      setBusy(false);
    }
  }

  return (
    <FormScreen title="Receipt printer" subtitle="This tablet's printer" onClose={onClose}>
      {!supported && (
        <EmptyState
          title="This build cannot print"
          body="Printer support arrived in a later version of the app. Install the latest build on this tablet."
        />
      )}

      {supported && bluetoothOff && (
        <View className="mb-md rounded-md border border-warning-fg bg-warning-bg p-md">
          <Text className="text-sm text-warning-fg">
            Bluetooth is off on this tablet. Turn it on in Settings, then come back.
          </Text>
        </View>
      )}

      {supported && (
        <>
          <Text className="text-sm text-neutral-600">
            Pair the printer in Android Settings first (it asks for a PIN — 0000). It then appears here.
          </Text>

          {printers !== null && printers.length === 0 && (
            <View className="mt-md">
              <EmptyState
                title="No paired printers"
                body="Open Settings, Connected devices, Pair new device, and pair the printer. Then reopen this screen."
              />
            </View>
          )}

          <View className="mt-md gap-sm">
            {(printers ?? []).map((printer) => {
              const isSelected = selected?.address === printer.address;
              return (
                <Pressable
                  key={printer.address}
                  onPress={() => void choose(printer)}
                  className={`flex-row items-center justify-between rounded-md border px-md py-sm ${
                    isSelected ? "border-navy-500 bg-navy-50" : "border-neutral-200 bg-white"
                  }`}
                  style={{ minHeight: tapTarget.pos }}
                >
                  <View className="flex-1 pr-sm">
                    <Text className="text-base font-medium text-neutral-900">{printer.name}</Text>
                    <Text className="mt-xs text-xs text-neutral-500">{printer.address}</Text>
                  </View>
                  {isSelected && <Text className="text-sm font-semibold text-navy-700">In use</Text>}
                </Pressable>
              );
            })}
          </View>

          {selected && (
            <Pressable
              onPress={() => void testPrint()}
              disabled={busy}
              className="mt-lg items-center justify-center rounded-md bg-navy-500 py-md active:bg-navy-600 disabled:opacity-40"
              style={{ minHeight: tapTarget.posPrimary }}
            >
              <Text className="text-lg font-semibold text-white">
                {busy ? "Printing..." : "Print a test receipt"}
              </Text>
            </Pressable>
          )}

          {pending.length > 0 && (
            <View className="mt-lg rounded-md border border-warning-fg bg-warning-bg p-md">
              <Text className="text-sm font-medium text-warning-fg">
                {pending.length} receipt{pending.length === 1 ? "" : "s"} waiting to print
              </Text>
              {pending.slice(-3).map((job) => (
                <Text key={job.id} className="mt-xs text-xs text-warning-fg">
                  {job.label}
                </Text>
              ))}
              <Pressable
                onPress={() => void flushWaiting()}
                disabled={busy || selected === null}
                className="mt-sm items-center justify-center rounded-md bg-navy-500 py-sm disabled:opacity-40"
                style={{ minHeight: tapTarget.pos }}
              >
                <Text className="text-base font-medium text-white">{busy ? "Printing..." : "Print them now"}</Text>
              </Pressable>
            </View>
          )}

          {message !== null && <Text className="mt-md text-sm text-success-fg">{message}</Text>}
          {error !== null && <Text className="mt-md text-sm text-danger-fg">{error}</Text>}

          {selected && (
            <Pressable
              onPress={() => {
                void saveSelectedPrinter(null);
                setSelected(null);
                setMessage(null);
              }}
              className="mt-lg items-center justify-center py-sm"
              style={{ minHeight: tapTarget.web }}
            >
              <Text className="text-sm font-medium text-neutral-500">Stop using this printer</Text>
            </Pressable>
          )}
        </>
      )}
    </FormScreen>
  );
}

/** A representative receipt: long description, change due, a real total. */
function sampleReceipt(store: ReturnType<typeof buildReceiptStore>) {
  return {
    store,
    deviceReference: "TEST-RECEIPT",
    serverInvoiceNo: null,
    occurredAt: new Date(),
    cashierName: "Test print",
    lines: [
      {
        description: "Degree Gown — Polyester — Degree — Black",
        qty: 1,
        unitPriceCents: 80_000,
        discountCents: 0,
        lineTotalCents: 80_000,
      },
    ],
    subtotalCents: 80_000,
    discountCents: 0,
    taxCents: 0,
    totalCents: 80_000,
    payments: [{ method: "cash" as const, amountCents: 100_000, tenderedCents: 100_000, changeCents: 20_000 }],
    hire: null,
  };
}
