import { v5 as uuidv5 } from "uuid";

/**
 * Fixed namespace for deterministic ids of seeded rows. The phone and the tablet
 * each import the seed catalogue on first run; giving "BG Primer" the same id on
 * both means sync merges them instead of creating duplicates (ADR-006).
 * Never change this value.
 */
const SEED_NAMESPACE = "6f1c2a52-9d3e-4f8b-a1c7-5e2d8b4f0a91";

/** Kept free of Expo imports so code that only needs fixed ids runs in tests. */
export function seedId(kind: string, naturalKey: string): string {
  return uuidv5(`${kind}:${naturalKey.trim().toLowerCase()}`, SEED_NAMESPACE);
}
