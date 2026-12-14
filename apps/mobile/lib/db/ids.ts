import { getRandomBytes } from "expo-crypto";
import { v7 as uuidv7 } from "uuid";

export { seedId } from "./seedId";

/**
 * Time-ordered UUIDv7 for every new row, generated on the device (rule 6), so
 * nothing ever waits on the server for an id. Randomness comes from expo-crypto
 * (the platform CSPRNG) rather than a global polyfill.
 */
export function newId(): string {
  return uuidv7({ random: getRandomBytes(16) });
}
