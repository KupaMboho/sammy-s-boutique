import { useCallback, useRef, useState } from "react";

/**
 * Runs an async submit at most once at a time, and reports whether it's busy.
 *
 * `disabled={busy}` alone does not prevent a double submit. React state updates
 * are not visible synchronously, so two taps landing in the same tick both read
 * the old `false`, both pass the check, and both run — which on the sell path
 * means two `uuidv7()` transaction ids and a customer's sale recorded twice.
 * A ref flips synchronously, so the second tap sees it.
 *
 * The ref is released only after the promise settles, so it also covers the
 * whole in-flight window, not just the tap.
 */
export function useSubmitGuard(): {
  readonly busy: boolean;
  /** Returns true if the work ran, false if a submit was already in flight. */
  run: (work: () => Promise<void>) => Promise<boolean>;
} {
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);

  const run = useCallback(async (work: () => Promise<void>): Promise<boolean> => {
    if (inFlight.current) return false;
    inFlight.current = true;
    setBusy(true);
    try {
      await work();
      return true;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }, []);

  return { busy, run };
}
