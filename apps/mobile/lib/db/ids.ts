import { getRandomBytes } from "expo-crypto";
import { v5 as uuidv5, v7 as uuidv7 } from "uuid";

/**
 * Time-ordered UUIDv7 for every new row, generated on the device (rule 6), so
 * nothing ever waits on the server for an id. Randomness comes from expo-crypto
 * (the platform CSPRNG) rather than a global polyfill.
 */
export function newId(): string {
  return uuidv7({ random: getRandomBytes(16) });
}

/**
 * Fixed namespace for deterministic ids of seeded rows. The phone and the tablet
 * each import the seed catalogue on first run; giving "BG Primer" the same id on
 * both means sync merges them instead of creating duplicates (ADR-006).
 * Never change this value.
 */
const SEED_NAMESPACE = "6f1c2a52-9d3e-4f8b-a1c7-5e2d8b4f0a91";

export function seedId(kind: string, naturalKey: string): string {
  return uuidv5(`${kind}:${naturalKey.trim().toLowerCase()}`, SEED_NAMESPACE);
}
