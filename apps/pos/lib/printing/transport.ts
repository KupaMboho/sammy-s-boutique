/* eslint-disable @typescript-eslint/no-explicit-any */
import { PermissionsAndroid, Platform } from "react-native";

/**
 * Talking to the counter's thermal printer over Bluetooth Classic.
 *
 * The printers bought are GOOJPRT PT-210s: 58mm, 384 dots per line, ESC/POS
 * "compatible with order sets", Bluetooth Classic SPP (they pair with PIN 0000
 * and advertise as PT210A). Classic, not BLE — which is why this uses
 * react-native-bluetooth-classic and not react-native-ble-plx; the two share no
 * abstraction and picking wrong means the wrong native module in the build.
 *
 * Pairing stays in Android's own Settings rather than being rebuilt here. The
 * OS already does it well, it survives the app being reinstalled, and it means
 * this app never scans — so it needs BLUETOOTH_CONNECT and neither
 * BLUETOOTH_SCAN nor location, which a scanning app would have to ask for and
 * justify.
 */

export interface PairedPrinter {
  readonly address: string;
  readonly name: string;
}

/**
 * The native module, or null.
 *
 * Null is a normal state, not a failure: native code cannot arrive over the
 * air, so any build made before this dependency was added has no module here.
 * Every caller treats that as "no printer available" rather than crashing —
 * the app has to keep selling on a tablet that has not been rebuilt yet.
 */
function nativeModule(): any | null {
  if (Platform.OS !== "android") return null;
  try {
    // Required lazily so an older bundle that lacks the native side loads and
    // runs instead of throwing at import time and taking the whole app down.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("react-native-bluetooth-classic");
    return mod?.default ?? mod ?? null;
  } catch {
    return null;
  }
}

export function isPrintingSupported(): boolean {
  return nativeModule() !== null;
}

/** Android 12+ gates connecting to a bonded device behind a runtime grant. */
async function ensurePermission(): Promise<boolean> {
  if (Platform.OS !== "android") return false;
  const permission = (PermissionsAndroid.PERMISSIONS as any).BLUETOOTH_CONNECT;
  // Below Android 12 the constant does not exist and the manifest grant is
  // enough; there is nothing to request.
  if (!permission) return true;
  const already = await PermissionsAndroid.check(permission);
  if (already) return true;
  const result = await PermissionsAndroid.request(permission, {
    title: "Connect to the receipt printer",
    message: "The till needs Bluetooth to send receipts to the printer at this counter.",
    buttonPositive: "Allow",
  });
  return result === PermissionsAndroid.RESULTS.GRANTED;
}

/**
 * Printers already paired in Android Settings.
 *
 * Bonded devices only — this never scans. If the printer is not in this list it
 * has not been paired yet, which is a job for Settings, not for the till.
 */
export async function listPairedPrinters(): Promise<readonly PairedPrinter[]> {
  const bt = nativeModule();
  if (!bt) return [];
  if (!(await ensurePermission())) return [];
  const devices = await bt.getBondedDevices();
  return (devices ?? []).map((d: any) => ({ address: String(d.address), name: String(d.name ?? d.address) }));
}

export async function isBluetoothOn(): Promise<boolean> {
  const bt = nativeModule();
  if (!bt) return false;
  try {
    return Boolean(await bt.isBluetoothEnabled());
  } catch {
    return false;
  }
}

/**
 * Sends raw ESC/POS bytes to one printer.
 *
 * Connects, writes, disconnects, every time. Holding the connection open
 * between sales sounds cheaper and is worse in a shop: the printer sleeps, goes
 * out of range, or has its battery pulled, and a stale handle then fails on the
 * one write that mattered. Connecting per receipt costs about a second and
 * fails honestly.
 *
 * The library's write takes a string, so the bytes are passed as base64 —
 * anything else mangles the control codes, which are not valid text.
 */
export async function printBytes(address: string, bytes: Uint8Array): Promise<void> {
  const bt = nativeModule();
  if (!bt) throw new Error("This build has no printer support. Install the latest app.");
  if (!(await ensurePermission())) throw new Error("Bluetooth permission was refused.");
  if (!(await isBluetoothOn())) throw new Error("Bluetooth is off on this tablet.");

  const device = await bt.connectToDevice(address, { delimiter: "", charset: "ascii" });
  if (!device) throw new Error("Could not connect to the printer.");
  try {
    for (let offset = 0; offset < bytes.length; offset += CHUNK_BYTES) {
      await device.write(toBase64(bytes.slice(offset, offset + CHUNK_BYTES)), "base64");
      await pause(CHUNK_PAUSE_MS);
    }
    // The head is still physically printing after the last byte is accepted.
    // Disconnecting mid-feed truncates the tail of the receipt.
    await pause(TAIL_MS);
  } finally {
    // Disconnect even when the write failed, or the next attempt inherits a
    // half-open connection and fails for a reason that has nothing to do with
    // the printer.
    try {
      await bt.disconnectFromDevice(address);
    } catch {
      // Already gone — the printer sleeping is the usual cause, and it is not
      // worth surfacing over whatever the real error was.
    }
  }
}

/**
 * Written in small pieces, with a breath between them.
 *
 * The first real receipt stopped four lines from the end and then jammed the
 * printer so completely that it refused the next one. The whole ~900 bytes had
 * been handed to the socket in a single write. The PT-210 has a small buffer
 * and prints at 90mm/s — the bytes arrive far faster than the paper moves, the
 * buffer overruns, and it prints what it managed to hold and locks up.
 *
 * Bluetooth Classic SPP offers no flow control to wait on, so the pacing has to
 * be ours. 128 bytes is roughly four lines of this receipt, and 40ms is about
 * what those lines take to print. A whole receipt costs under a second of
 * pacing, which nobody at a counter will notice; a jammed printer costs the
 * sale in front of them.
 */
const CHUNK_BYTES = 128;
const CHUNK_PAUSE_MS = 40;
/** Time for the last lines and the tear-off feed to clear the head. */
const TAIL_MS = 400;

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** No Buffer in the RN runtime, and the payload is small enough not to need one. */
export function toBase64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = i + 1 < bytes.length ? bytes[i + 1]! : undefined;
    const c = i + 2 < bytes.length ? bytes[i + 2]! : undefined;
    out += B64[a >> 2];
    out += B64[((a & 3) << 4) | ((b ?? 0) >> 4)];
    out += b === undefined ? "=" : B64[((b & 15) << 2) | ((c ?? 0) >> 6)];
    out += c === undefined ? "=" : B64[c & 63];
  }
  return out;
}
