import { describe, expect, it } from "vitest";
import { MAX_AUTOMATIC_ATTEMPTS, computeBackoffMs, hasExceededRetryBudget } from "./backoff";

const noJitter = () => 0.5; // random() midpoint -> jitter term is exactly 0

describe("computeBackoffMs", () => {
  it("grows exponentially with attempt count", () => {
    expect(computeBackoffMs(0, noJitter)).toBe(1_000);
    expect(computeBackoffMs(1, noJitter)).toBe(2_000);
    expect(computeBackoffMs(2, noJitter)).toBe(4_000);
    expect(computeBackoffMs(3, noJitter)).toBe(8_000);
  });

  it("caps at 30s so a flaky network still retries every ~30s, not minutes later", () => {
    expect(computeBackoffMs(10, noJitter)).toBe(30_000);
    expect(computeBackoffMs(20, noJitter)).toBe(30_000);
  });

  it("applies jitter within ±20% of the capped delay", () => {
    const maxJitter = () => 1; // random()=1 -> +20%
    const minJitter = () => 0; // random()=0 -> -20%
    expect(computeBackoffMs(0, maxJitter)).toBe(1_200);
    expect(computeBackoffMs(0, minJitter)).toBe(800);
  });

  it("never returns a negative delay even at the jitter floor", () => {
    const result = computeBackoffMs(0, () => 0);
    expect(result).toBeGreaterThanOrEqual(0);
  });

  it("rejects a negative or fractional attempt count", () => {
    expect(() => computeBackoffMs(-1)).toThrow(RangeError);
    expect(() => computeBackoffMs(1.5)).toThrow(RangeError);
  });
});

describe("hasExceededRetryBudget", () => {
  it("allows retries under the budget", () => {
    expect(hasExceededRetryBudget(MAX_AUTOMATIC_ATTEMPTS - 1)).toBe(false);
  });

  it("stops at the budget rather than retrying forever", () => {
    expect(hasExceededRetryBudget(MAX_AUTOMATIC_ATTEMPTS)).toBe(true);
    expect(hasExceededRetryBudget(MAX_AUTOMATIC_ATTEMPTS + 5)).toBe(true);
  });
});
