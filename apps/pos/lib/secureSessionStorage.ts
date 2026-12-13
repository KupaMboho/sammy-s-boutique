import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * Where the tablet's Supabase session lives.
 *
 * It used to be plain AsyncStorage, which is unencrypted: anyone who can read
 * the app's sandbox (a rooted device, an ADB backup, a stolen tablet) gets a
 * refresh token that renews itself indefinitely — durable API credentials, not
 * just a device. See docs/SECURITY_REVIEW.md §3.1.
 *
 * SecureStore puts it behind the Android Keystore instead. ADR-010 originally
 * rejected SecureStore over its ~2KB per-value limit, which a Supabase session
 * exceeds — so this chunks the value across several keys rather than reaching
 * for encryption of its own. Splitting a blob is boring and verifiable;
 * hand-rolled crypto is neither, and the OS keystore is the thing actually
 * protecting the bytes.
 *
 * SecureStore is a native module, so it only exists once a build includes it.
 * Until then this falls back to AsyncStorage and the app keeps working exactly
 * as before — the alternative is a hard crash on a device whose binary predates
 * the dependency.
 */

interface SecureStoreModule {
  getItemAsync: (key: string) => Promise<string | null>;
  setItemAsync: (key: string, value: string) => Promise<void>;
  deleteItemAsync: (key: string) => Promise<void>;
}

/** Comfortably under SecureStore's ~2048-byte ceiling, leaving room for keys. */
const CHUNK_SIZE = 1800;
const COUNT_SUFFIX = "__chunks";

let secureStore: SecureStoreModule | null | undefined;

function loadSecureStore(): SecureStoreModule | null {
  if (secureStore !== undefined) return secureStore;
  try {
    // Required lazily and defensively: on a build without the native module
    // this throws, and a session store that throws on import bricks the app.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("expo-secure-store") as SecureStoreModule;
    secureStore = typeof mod?.getItemAsync === "function" ? mod : null;
  } catch {
    secureStore = null;
  }
  return secureStore;
}

/** True when sessions are actually being stored encrypted. */
export function isSessionStorageEncrypted(): boolean {
  return loadSecureStore() !== null;
}

function chunkKey(key: string, index: number): string {
  return `${key}__${index}`;
}

async function readChunked(store: SecureStoreModule, key: string): Promise<string | null> {
  const rawCount = await store.getItemAsync(`${key}${COUNT_SUFFIX}`);
  if (!rawCount) return null;
  const count = Number.parseInt(rawCount, 10);
  if (!Number.isFinite(count) || count <= 0) return null;

  const parts: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const part = await store.getItemAsync(chunkKey(key, index));
    // A missing chunk means a partial write or a partial wipe. Treating that as
    // "no session" is right: half a token is not a token, and returning it
    // would fail authentication in a far more confusing way.
    if (part === null) return null;
    parts.push(part);
  }
  return parts.join("");
}

async function clearChunked(store: SecureStoreModule, key: string): Promise<void> {
  const rawCount = await store.getItemAsync(`${key}${COUNT_SUFFIX}`);
  const count = rawCount ? Number.parseInt(rawCount, 10) : 0;
  for (let index = 0; index < (Number.isFinite(count) ? count : 0); index += 1) {
    await store.deleteItemAsync(chunkKey(key, index));
  }
  await store.deleteItemAsync(`${key}${COUNT_SUFFIX}`);
}

export const secureSessionStorage = {
  async getItem(key: string): Promise<string | null> {
    const store = loadSecureStore();
    if (!store) return AsyncStorage.getItem(key);

    const secure = await readChunked(store, key);
    if (secure !== null) return secure;

    // First run on a build that has SecureStore: adopt the session the old
    // storage already holds, so upgrading doesn't silently sign the tablet out
    // and demand device credentials nobody has to hand at the counter.
    const legacy = await AsyncStorage.getItem(key);
    if (legacy === null) return null;
    await this.setItem(key, legacy);
    await AsyncStorage.removeItem(key);
    return legacy;
  },

  async setItem(key: string, value: string): Promise<void> {
    const store = loadSecureStore();
    if (!store) return AsyncStorage.setItem(key, value);

    // Clear first: a shorter session than last time would otherwise leave
    // stale trailing chunks that a later read would splice back on.
    await clearChunked(store, key);

    const chunks: string[] = [];
    for (let offset = 0; offset < value.length; offset += CHUNK_SIZE) {
      chunks.push(value.slice(offset, offset + CHUNK_SIZE));
    }
    for (const [index, chunk] of chunks.entries()) {
      await store.setItemAsync(chunkKey(key, index), chunk);
    }
    await store.setItemAsync(`${key}${COUNT_SUFFIX}`, String(chunks.length));
  },

  async removeItem(key: string): Promise<void> {
    const store = loadSecureStore();
    // Always clear AsyncStorage too — a device mid-migration may hold a copy in
    // both, and a sign-out that leaves one behind is worse than useless.
    await AsyncStorage.removeItem(key);
    if (store) await clearChunked(store, key);
  },
};
