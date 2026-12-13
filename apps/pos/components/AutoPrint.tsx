import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { tapTarget } from "@sammys/ui/tokens";
import { flushPrintQueue, printOrQueue } from "../lib/printing/printQueue";
import { isPrintingSupported } from "../lib/printing/transport";

type PrintState = "idle" | "printing" | "printed" | "failed";

/**
 * Prints once, on arrival, and never blocks the screen it sits on.
 *
 * Every caller is past the point where money has changed hands, so a printer
 * that is asleep, out of paper or out of range queues the job and says so
 * (CLAUDE.md rule 10). It cannot fail the transaction.
 *
 * `render` is called lazily, and only its first result is used: the guard is a
 * ref rather than state so a re-render mid-print cannot start a second one and
 * hand the customer two copies.
 */
export function useAutoPrint(
  id: string,
  label: string,
  render: (opts: { reprint: boolean }) => Uint8Array,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const [state, setState] = useState<PrintState>("idle");
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);
  // Kept in a ref so the effect does not re-run when a caller passes a fresh
  // closure on every render, which is the normal way to write one.
  const renderRef = useRef(render);
  renderRef.current = render;

  useEffect(() => {
    if (!enabled || started.current || !isPrintingSupported()) return;
    started.current = true;
    void (async () => {
      setState("printing");
      const outcome = await printOrQueue(id, label, renderRef.current({ reprint: false }));
      if (outcome.ok) {
        setState("printed");
        // The printer just answered, so anything that failed earlier is worth
        // another try now — this is the moment it is known to be reachable.
        void flushPrintQueue();
      } else {
        setState("failed");
        setError(outcome.error);
      }
    })();
  }, [id, label, enabled]);

  /** After the automatic one has gone, any further copy is a reprint. */
  async function retry(): Promise<void> {
    setState("printing");
    setError(null);
    const outcome = await printOrQueue(id, label, renderRef.current({ reprint: state === "printed" }));
    setState(outcome.ok ? "printed" : "failed");
    setError(outcome.error);
  }

  return { state: enabled ? state : ("idle" as PrintState), error, retry };
}

/**
 * The one line of feedback a cashier gets about the printer.
 *
 * "Sent", not "printed". Bluetooth SPP gives no acknowledgement that paper
 * moved — a resolved write means the bytes reached the socket. Saying
 * "printed" when the roll was empty is how a cashier stops trusting it.
 */
export function PrintStatus({
  state,
  error,
  onRetry,
  noun = "Receipt",
}: {
  readonly state: PrintState;
  readonly error: string | null;
  readonly onRetry: () => void;
  readonly noun?: string;
}) {
  if (!isPrintingSupported()) return null;
  return (
    <View className="mt-md">
      {state === "printing" && (
        <Text className="text-center text-sm text-neutral-500">Printing {noun.toLowerCase()}...</Text>
      )}
      {state === "printed" && (
        <Text className="text-center text-sm text-success-fg">{noun} sent to the printer</Text>
      )}
      {state === "failed" && (
        <Pressable
          onPress={onRetry}
          className="items-center justify-center rounded-md border border-warning-fg bg-warning-bg px-md py-sm"
          style={{ minHeight: tapTarget.pos }}
        >
          <Text className="text-center text-sm font-medium text-warning-fg">
            {error ?? "Could not print."} Saved to print later — tap to try again.
          </Text>
        </Pressable>
      )}
    </View>
  );
}
