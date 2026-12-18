import { describe, expect, it } from "vitest";
import {
  PIN_MAX_ATTEMPTS,
  SIGN_IN_FAILED_MESSAGE,
  PinFormatError,
  hashPin,
  needsRehash,
  passwordProblem,
  pinLockoutMs,
  signInErrorMessage,
  verifyPin,
} from "./auth";

describe("hashPin / verifyPin", () => {
  it("verifies a correct PIN against its own hash", async () => {
    const hash = hashPin("4821");
    expect(await verifyPin("4821", hash)).toBe(true);
  });

  it("rejects a wrong PIN", async () => {
    const hash = hashPin("4821");
    expect(await verifyPin("0000", hash)).toBe(false);
  });

  it("never stores the PIN in plaintext", () => {
    const hash = hashPin("4821");
    expect(hash).not.toContain("4821");
  });

  it("accepts 4 to 6 digit PINs", () => {
    expect(() => hashPin("1234")).not.toThrow();
    expect(() => hashPin("123456")).not.toThrow();
  });

  it("rejects a PIN outside 4-6 digits", () => {
    expect(() => hashPin("123")).toThrow(PinFormatError);
    expect(() => hashPin("1234567")).toThrow(PinFormatError);
  });

  it("rejects a non-numeric PIN", () => {
    expect(() => hashPin("abcd")).toThrow(PinFormatError);
  });

  it("verifyPin resolves false rather than throwing on a malformed candidate", async () => {
    const hash = hashPin("4821");
    expect(await verifyPin("not-a-pin", hash)).toBe(false);
  });

  it("produces a different hash each time (random salt), but both still verify", async () => {
    const first = hashPin("4821");
    const second = hashPin("4821");
    expect(first).not.toBe(second);
    expect(await verifyPin("4821", first)).toBe(true);
    expect(await verifyPin("4821", second)).toBe(true);
  });
});

describe("needsRehash", () => {
  it("does not ask to rehash a hash already at the current cost", () => {
    expect(needsRehash(hashPin("4821"))).toBe(false);
  });

  it("asks to rehash a legacy hash written at a higher cost", () => {
    // A real cost-10 hash, the work factor used before ADR-013.
    expect(needsRehash("$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy")).toBe(true);
  });

  it("never asks to rehash a lower-cost hash (only ever upgrades downward in cost, never back up)", () => {
    expect(needsRehash("$2a$06$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy")).toBe(false);
  });

  it("returns false for an unparseable hash rather than throwing on the success path", () => {
    expect(needsRehash("not-a-bcrypt-hash")).toBe(false);
    expect(needsRehash("")).toBe(false);
  });
});

describe("pinLockoutMs", () => {
  it("does not lock before the attempt limit", () => {
    expect(pinLockoutMs(0)).toBe(0);
    expect(pinLockoutMs(PIN_MAX_ATTEMPTS - 1)).toBe(0);
  });

  it("locks once the limit is reached", () => {
    expect(pinLockoutMs(PIN_MAX_ATTEMPTS)).toBeGreaterThan(0);
  });

  it("escalates with further failures, then caps", () => {
    const first = pinLockoutMs(PIN_MAX_ATTEMPTS);
    const second = pinLockoutMs(PIN_MAX_ATTEMPTS + 1);
    const third = pinLockoutMs(PIN_MAX_ATTEMPTS + 2);
    expect(second).toBeGreaterThan(first);
    expect(third).toBeGreaterThan(second);
    expect(first).toBe(30_000);
    // Capped at an hour, not unbounded — a mistyping cashier must always recover by waiting.
    expect(pinLockoutMs(PIN_MAX_ATTEMPTS + 4)).toBe(3_600_000);
    expect(pinLockoutMs(PIN_MAX_ATTEMPTS + 99)).toBe(3_600_000);
  });
});

describe("signInErrorMessage", () => {
  it("says nothing when there is no error", () => {
    expect(signInErrorMessage(null)).toBeNull();
    expect(signInErrorMessage(undefined)).toBeNull();
  });

  it("gives one identical answer whether the account exists or not", () => {
    // The whole point: an attacker types an address and cannot tell these apart.
    const unknownAddress = signInErrorMessage({
      code: "invalid_credentials",
      status: 400,
      message: "Invalid login credentials",
    });
    const realAccountWrongPassword = signInErrorMessage({
      code: "invalid_credentials",
      status: 400,
      message: "Invalid login credentials",
    });
    const realAccountUnconfirmed = signInErrorMessage({
      code: "email_not_confirmed",
      status: 400,
      message: "Email not confirmed",
    });
    const realAccountBanned = signInErrorMessage({
      code: "user_banned",
      status: 403,
      message: "User is banned",
    });

    expect(unknownAddress).toBe(SIGN_IN_FAILED_MESSAGE);
    expect(realAccountWrongPassword).toBe(SIGN_IN_FAILED_MESSAGE);
    expect(realAccountUnconfirmed).toBe(SIGN_IN_FAILED_MESSAGE);
    expect(realAccountBanned).toBe(SIGN_IN_FAILED_MESSAGE);
  });

  it("never leaks the server's own wording", () => {
    // GoTrue's text is what names the account state; if any of it survives into
    // the returned string the neutralisation has failed.
    const leaky = [
      "Email not confirmed",
      "User not found",
      "User is banned",
      "Invalid login credentials",
    ];
    for (const message of leaky) {
      const shown = signInErrorMessage({ code: "email_not_confirmed", status: 400, message });
      expect(shown).not.toContain(message);
    }
  });

  it("still distinguishes rate limiting, which describes the attempt not the account", () => {
    const shown = signInErrorMessage({
      code: "over_request_rate_limit",
      status: 429,
      message: "rate limited",
    });
    expect(shown).not.toBe(SIGN_IN_FAILED_MESSAGE);
    expect(shown).toMatch(/too many/i);
  });

  it("still distinguishes a request that never reached the auth server", () => {
    // No status: a dead network or a bad URL. Telling the user to check their
    // password there sends them hunting for a problem that isn't theirs.
    const shown = signInErrorMessage({ message: "Failed to fetch" });
    expect(shown).toMatch(/connection|reach/i);
  });

  it("treats an unrecognised failure that did reach the server as a failed sign-in", () => {
    expect(signInErrorMessage({ status: 400, message: "something new" })).toBe(
      SIGN_IN_FAILED_MESSAGE,
    );
  });
});

describe("passwordProblem", () => {
  it("accepts 8+ characters with letters and numbers", () => {
    expect(passwordProblem("nails2026")).toBeNull();
    expect(passwordProblem("A1b2c3d4")).toBeNull();
  });
  it("refuses short passwords", () => {
    expect(passwordProblem("abc123")).toBe("Use at least 8 characters.");
  });
  it("refuses letters only or numbers only", () => {
    expect(passwordProblem("password")).toBe("Use letters and numbers together.");
    expect(passwordProblem("12345678")).toBe("Use letters and numbers together.");
  });
});
