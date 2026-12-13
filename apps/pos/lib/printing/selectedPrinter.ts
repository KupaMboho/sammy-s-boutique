import AsyncStorage from "@react-native-async-storage/async-storage";

const KEY = "ebc.printer.selected";

export interface SelectedPrinter {
  readonly address: string;
  readonly name: string;
}

/**
 * Which printer this tablet prints to.
 *
 * Device-local, not a branch setting and not synced. Each counter has its own
 * printer sitting next to it, and a till that inherited another shop's MAC
 * address would fail to print with no obvious reason why. It also has to
 * survive with the network down, like everything else at the counter.
 */
export async function loadSelectedPrinter(): Promise<SelectedPrinter | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const { address, name } = parsed as Record<string, unknown>;
    if (typeof address !== "string" || typeof name !== "string") return null;
    return { address, name };
  } catch {
    // A corrupt preference must not stop the till starting; it just means no
    // printer is chosen yet.
    return null;
  }
}

export async function saveSelectedPrinter(printer: SelectedPrinter | null): Promise<void> {
  if (printer === null) {
    await AsyncStorage.removeItem(KEY);
    return;
  }
  await AsyncStorage.setItem(KEY, JSON.stringify(printer));
}
