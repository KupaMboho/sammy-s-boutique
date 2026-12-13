import AsyncStorage from "@react-native-async-storage/async-storage";
import { loadSelectedPrinter } from "./selectedPrinter";
import { isPrintingSupported, printBytes, toBase64 } from "./transport";

const KEY = "ebc.printer.queue";
const MAX_QUEUED = 50;

export interface PendingPrint {
  readonly id: string;
  /** What it is, for the cashier: "Receipt EBC-EBC01-260910-0001". */
  readonly label: string;
  /** The ESC/POS stream, base64 — already rendered, so a later app version
   *  cannot silently reformat a receipt the customer was promised. */
  readonly payload: string;
  readonly queuedAt: string;
  readonly attempts: number;
  readonly lastError: string | null;
}

/**
 * Receipts that could not be printed yet.
 *
 * The sale is committed before this is ever called — the counter must not stop
 * because a printer is asleep, out of paper, or out of range (CLAUDE.md rule
 * 10). So a failed print becomes a queued one rather than a failed sale, and
 * the shop has a visible list of what still owes paper instead of silence.
 *
 * Device-local and not synced. A receipt belongs to the counter that took the
 * money and the printer sitting next to it; another branch has no use for it
 * and no printer to send it to.
 *
 * Stores the rendered bytes rather than the receipt data. Re-rendering later
 * would print whatever the current code produces, which is not necessarily what
 * the sale looked like when it happened.
 */
async function read(): Promise<PendingPrint[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PendingPrint[]) : [];
  } catch {
    return [];
  }
}

async function write(jobs: readonly PendingPrint[]): Promise<void> {
  try {
    // Newest kept. An unbounded queue on a tablet that has been without a
    // printer for a week is a slow memory leak, and the oldest unprinted
    // receipt is also the least likely to still be wanted.
    await AsyncStorage.setItem(KEY, JSON.stringify(jobs.slice(-MAX_QUEUED)));
  } catch {
    // Losing the queue is bad; crashing the till over it is worse.
  }
}

export async function pendingPrints(): Promise<readonly PendingPrint[]> {
  return read();
}

export async function queuePrint(id: string, label: string, bytes: Uint8Array): Promise<void> {
  const jobs = await read();
  if (jobs.some((job) => job.id === id)) return;
  await write([
    ...jobs,
    { id, label, payload: toBase64(bytes), queuedAt: new Date().toISOString(), attempts: 0, lastError: null },
  ]);
}

export async function removePrint(id: string): Promise<void> {
  await write((await read()).filter((job) => job.id !== id));
}

export interface PrintOutcome {
  readonly ok: boolean;
  /** Why it did not print, in words a cashier can act on. */
  readonly error: string | null;
}

/**
 * Tries to print now; queues it if that fails.
 *
 * Never throws. Every caller is on a path where money has already changed
 * hands, and an exception there would surface as a failed sale — the one thing
 * this must never look like.
 */
export async function printOrQueue(id: string, label: string, bytes: Uint8Array): Promise<PrintOutcome> {
  if (!isPrintingSupported()) {
    return { ok: false, error: "This build has no printer support." };
  }
  const printer = await loadSelectedPrinter();
  if (!printer) {
    await queuePrint(id, label, bytes);
    return { ok: false, error: "No printer chosen for this tablet yet." };
  }
  try {
    await printBytes(printer.address, bytes);
    await removePrint(id);
    return { ok: true, error: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not reach the printer.";
    await queuePrint(id, label, bytes);
    await bumpAttempt(id, message);
    return { ok: false, error: message };
  }
}

async function bumpAttempt(id: string, error: string): Promise<void> {
  const jobs = await read();
  await write(jobs.map((job) => (job.id === id ? { ...job, attempts: job.attempts + 1, lastError: error } : job)));
}

/**
 * Sends everything still waiting.
 *
 * Called when a printer is chosen and after a successful print — the two
 * moments a printer is known to be reachable. Stops at the first failure rather
 * than hammering a printer that is plainly off, and keeps the order receipts
 * were taken in.
 */
export async function flushPrintQueue(): Promise<{ printed: number; remaining: number }> {
  const printer = await loadSelectedPrinter();
  const jobs = await read();
  if (!printer || !isPrintingSupported() || jobs.length === 0) {
    return { printed: 0, remaining: jobs.length };
  }

  let printed = 0;
  for (const job of jobs) {
    try {
      await printBytes(printer.address, fromBase64(job.payload));
      await removePrint(job.id);
      printed += 1;
    } catch (error) {
      await bumpAttempt(job.id, error instanceof Error ? error.message : "Could not reach the printer.");
      break;
    }
  }
  return { printed, remaining: (await read()).length };
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function fromBase64(value: string): Uint8Array {
  const clean = value.replace(/=+$/, "");
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of clean) {
    const index = B64.indexOf(ch);
    if (index === -1) continue;
    buffer = (buffer << 6) | index;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }
  return Uint8Array.from(out);
}
