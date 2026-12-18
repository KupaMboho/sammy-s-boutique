import { describe, expect, it } from "vitest";
import { createMutation } from "./outbox";
import {
  AuthError,
  CodeRequiredError,
  tokenAal,
  type FetchLike,
  needsRefresh,
  refreshSession,
  signInStep,
  signInWithPassword,
  supabaseRemote,
  verifyTotpCode,
} from "./supabase";
import type { QueuedMutation } from "./types";

const CONFIG = { url: "https://demo.supabase.co/", key: "pk_test" };

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function fakeFetch(handler: (call: Call) => { status?: number; body: unknown }) {
  const calls: Call[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    const call: Call = {
      url,
      method: init?.method ?? "GET",
      headers: init?.headers ?? {},
      body: init?.body ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    const { status = 200, body } = handler(call);
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
      text: async () => JSON.stringify(body),
    };
  };
  return { fetchFn, calls };
}

const TOKENS = { accessToken: async () => "jwt-1" };

describe("sign-in", () => {
  it("posts the email and password and returns the session", async () => {
    const { fetchFn, calls } = fakeFetch(() => ({
      body: {
        access_token: "a",
        refresh_token: "r",
        expires_in: 3600,
        user: { id: "u1", email: "sammy@example.com" },
      },
    }));
    const session = await signInWithPassword(CONFIG, fetchFn, " sammy@example.com ", "pw", 1000);
    expect(calls[0]!.url).toBe("https://demo.supabase.co/auth/v1/token?grant_type=password");
    expect(calls[0]!.headers.apikey).toBe("pk_test");
    expect(calls[0]!.body).toEqual({ email: "sammy@example.com", password: "pw" });
    expect(session).toEqual({
      accessToken: "a",
      refreshToken: "r",
      expiresAt: 4600,
      userId: "u1",
      email: "sammy@example.com",
    });
  });

  it("says plainly when the password is wrong", async () => {
    const { fetchFn } = fakeFetch(() => ({
      status: 400,
      body: { error: "invalid_grant", error_description: "Invalid login credentials" },
    }));
    const attempt = signInWithPassword(CONFIG, fetchFn, "a@b.co", "bad");
    await expect(attempt).rejects.toBeInstanceOf(AuthError);
    await expect(attempt).rejects.toThrow("That email and password don't match.");
  });

  it("treats a server error as a problem to retry, not a refusal", async () => {
    const { fetchFn } = fakeFetch(() => ({ status: 503, body: { message: "down" } }));
    const attempt = refreshSession(CONFIG, fetchFn, "r");
    await expect(attempt).rejects.not.toBeInstanceOf(AuthError);
    await expect(attempt).rejects.toThrow("down");
  });

  it("refreshes a minute before the token runs out", () => {
    const session = {
      accessToken: "a",
      refreshToken: "r",
      expiresAt: 1000,
      userId: "u",
      email: "",
    };
    expect(needsRefresh(session, 930)).toBe(false);
    expect(needsRefresh(session, 941)).toBe(true);
  });
});

function queued(id: string, rowId: string): QueuedMutation {
  return {
    ...createMutation({
      id,
      table: "customers",
      op: "insert",
      rowId,
      payload: { id: rowId, name: "Rudo" },
      now: "2026-12-14T08:00:00.000Z",
    }),
    status: "pending",
  };
}

describe("supabaseRemote", () => {
  it("pushes a batch through sync_push and matches each answer to its change", async () => {
    const { fetchFn, calls } = fakeFetch(() => ({
      body: [
        { id: "m2", ok: false, error: "new row violates check constraint" },
        { id: "m1", ok: true },
      ],
    }));
    const remote = supabaseRemote(CONFIG, fetchFn, TOKENS);
    const outcomes = await remote.push([
      queued("m1", "c1"),
      queued("m2", "c2"),
      queued("m3", "c3"),
    ]);

    expect(calls[0]!.url).toBe("https://demo.supabase.co/rest/v1/rpc/sync_push");
    expect(calls[0]!.headers.Authorization).toBe("Bearer jwt-1");
    expect(calls[0]!.body).toEqual({
      mutations: [
        { id: "m1", table: "customers", op: "insert", payload: { id: "c1", name: "Rudo" } },
        { id: "m2", table: "customers", op: "insert", payload: { id: "c2", name: "Rudo" } },
        { id: "m3", table: "customers", op: "insert", payload: { id: "c3", name: "Rudo" } },
      ],
    });
    expect(outcomes).toEqual([
      { ok: true },
      { ok: false, error: "new row violates check constraint" },
      { ok: false, error: "The server did not answer for this change" },
    ]);
  });

  it("pulls a page after the cursor and returns the next cursor in device shape", async () => {
    const { fetchFn, calls } = fakeFetch(() => ({
      body: [
        {
          id: "p1",
          owner_id: "u",
          server_updated_at: "2026-12-14T08:00:00.000001+00:00",
          is_active: true,
        },
        {
          id: "p2",
          owner_id: "u",
          server_updated_at: "2026-12-14T08:00:00.000002+00:00",
          is_active: false,
        },
      ],
    }));
    const remote = supabaseRemote(CONFIG, fetchFn, TOKENS, { pageSize: 2 });
    const result = await remote.pull("products", "2026-12-14T07:00:00+00:00|p0");

    expect(calls[0]!.body).toEqual({
      tbl: "products",
      after_ts: "2026-12-14T07:00:00+00:00",
      after_id: "p0",
      max_rows: 2,
    });
    expect(result.rows).toEqual([
      { id: "p1", is_active: 1 },
      { id: "p2", is_active: 0 },
    ]);
    expect(result.nextWatermark).toBe("2026-12-14T08:00:00.000002+00:00|p2");
    expect(result.hasMore).toBe(true);
  });

  it("starts from the beginning with no watermark and reports nothing more on an empty page", async () => {
    const { fetchFn, calls } = fakeFetch(() => ({ body: [] }));
    const remote = supabaseRemote(CONFIG, fetchFn, TOKENS);
    const result = await remote.pull("sales", null);
    expect(calls[0]!.body).toMatchObject({ after_ts: null, after_id: null });
    expect(result).toEqual({ table: "sales", rows: [], nextWatermark: null, hasMore: false });
  });

  it("asks which tables changed in one request", async () => {
    const { fetchFn, calls } = fakeFetch(() => ({ body: ["sales"] }));
    const remote = supabaseRemote(CONFIG, fetchFn, TOKENS);
    const changed = await remote.changedTables!({ sales: "t1|s9" }, ["sales", "payments"]);
    expect(changed).toEqual(["sales"]);
    expect(calls[0]!.body).toEqual({
      watermarks: { sales: { ts: "t1", id: "s9" }, payments: null },
    });
  });

  it("is offline when signed out, without touching the network", async () => {
    const { fetchFn, calls } = fakeFetch(() => ({ body: {} }));
    const remote = supabaseRemote(CONFIG, fetchFn, { accessToken: async () => null });
    expect(await remote.isOnline()).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it("is offline when the network fails", async () => {
    const fetchFn: FetchLike = async () => {
      throw new TypeError("Network request failed");
    };
    const remote = supabaseRemote(CONFIG, fetchFn, TOKENS);
    expect(await remote.isOnline()).toBe(false);
  });

  it("passes the server's error message through", async () => {
    const { fetchFn } = fakeFetch(() => ({
      status: 404,
      body: { message: "Could not find the function public.sync_pull" },
    }));
    const remote = supabaseRemote(CONFIG, fetchFn, TOKENS);
    await expect(remote.pull("sales", null)).rejects.toThrow("Could not find the function");
  });
});

describe("authenticator codes (ADR-020)", () => {
  const tokenBody = (factors: unknown[]) => ({
    access_token: "a1",
    refresh_token: "r1",
    expires_in: 3600,
    user: { id: "u1", email: "sammy@example.com", factors },
  });

  it("signs straight in when no code is set up", async () => {
    const { fetchFn } = fakeFetch(() => ({ body: tokenBody([]) }));
    const step = await signInStep(CONFIG, fetchFn, "sammy@example.com", "pw", 1000);
    expect(step.kind).toBe("signed_in");
  });

  it("ignores a factor that was never verified", async () => {
    const { fetchFn } = fakeFetch(() => ({
      body: tokenBody([{ id: "f0", factor_type: "totp", status: "unverified" }]),
    }));
    expect((await signInStep(CONFIG, fetchFn, "s@e.co", "pw")).kind).toBe("signed_in");
  });

  it("asks for a code when a verified authenticator is on", async () => {
    const { fetchFn } = fakeFetch(() => ({
      body: tokenBody([{ id: "f1", factor_type: "totp", status: "verified" }]),
    }));
    const step = await signInStep(CONFIG, fetchFn, "s@e.co", "pw", 1000);
    expect(step).toMatchObject({ kind: "needs_code", factorId: "f1" });
  });

  it("challenges then verifies, returning the full session", async () => {
    const { fetchFn, calls } = fakeFetch((call) =>
      call.url.endsWith("/challenge")
        ? { body: { id: "c1" } }
        : {
            body: { access_token: "a2", refresh_token: "r2", expires_in: 3600, user: { id: "u1" } },
          },
    );
    const partial = {
      accessToken: "a1",
      refreshToken: "r1",
      expiresAt: 0,
      userId: "u1",
      email: "s@e.co",
    };
    const session = await verifyTotpCode(CONFIG, fetchFn, partial, "f1", "123 456", 1000);
    expect(calls.map((c) => c.url)).toEqual([
      "https://demo.supabase.co/auth/v1/factors/f1/challenge",
      "https://demo.supabase.co/auth/v1/factors/f1/verify",
    ]);
    expect(calls[0]!.headers.Authorization).toBe("Bearer a1");
    expect(calls[1]!.body).toEqual({ challenge_id: "c1", code: "123456" });
    expect(session).toEqual({
      accessToken: "a2",
      refreshToken: "r2",
      expiresAt: 4600,
      userId: "u1",
      email: "s@e.co",
    });
  });

  it("refuses a malformed code without calling the server", async () => {
    const { fetchFn, calls } = fakeFetch(() => ({ body: {} }));
    const partial = {
      accessToken: "a1",
      refreshToken: "r1",
      expiresAt: 0,
      userId: "u1",
      email: "",
    };
    await expect(verifyTotpCode(CONFIG, fetchFn, partial, "f1", "12a")).rejects.toBeInstanceOf(
      AuthError,
    );
    expect(calls).toHaveLength(0);
  });

  it("says plainly when the code is wrong", async () => {
    const { fetchFn } = fakeFetch((call) =>
      call.url.endsWith("/challenge")
        ? { body: { id: "c1" } }
        : { status: 422, body: { msg: "Invalid TOTP code entered" } },
    );
    const partial = {
      accessToken: "a1",
      refreshToken: "r1",
      expiresAt: 0,
      userId: "u1",
      email: "",
    };
    const attempt = verifyTotpCode(CONFIG, fetchFn, partial, "f1", "000000");
    await expect(attempt).rejects.toBeInstanceOf(AuthError);
    await expect(attempt).rejects.toThrow("That code didn't work");
  });
});

describe("tokenAal and refresh with codes on", () => {
  const jwt = (claims: object) =>
    `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;

  it("reads the assurance level from a token", () => {
    expect(tokenAal(jwt({ aal: "aal2", name: "Sammy ✨" }))).toBe("aal2");
    expect(tokenAal(jwt({ aal: "aal1" }))).toBe("aal1");
    expect(tokenAal("not-a-jwt")).toBeNull();
  });

  it("stops a refresh that would keep a password-only login going", async () => {
    const { fetchFn } = fakeFetch(() => ({
      body: {
        access_token: jwt({ aal: "aal1" }),
        refresh_token: "r2",
        expires_in: 3600,
        user: { id: "u1", factors: [{ id: "f1", factor_type: "totp", status: "verified" }] },
      },
    }));
    await expect(refreshSession(CONFIG, fetchFn, "r1")).rejects.toBeInstanceOf(CodeRequiredError);
  });

  it("refreshes a login that gave its code", async () => {
    const { fetchFn } = fakeFetch(() => ({
      body: {
        access_token: jwt({ aal: "aal2" }),
        refresh_token: "r2",
        expires_in: 3600,
        user: { id: "u1", factors: [{ id: "f1", factor_type: "totp", status: "verified" }] },
      },
    }));
    await expect(refreshSession(CONFIG, fetchFn, "r1")).resolves.toMatchObject({
      refreshToken: "r2",
    });
  });
});
