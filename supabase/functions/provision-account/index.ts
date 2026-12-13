// provision-account — the only path that creates a device or staff/admin Supabase
// Auth account and sets its app_metadata (DECISIONS.md ADR-010). app_metadata can
// only be written with the service-role key, so this cannot happen from a client.
//
// Two account kinds:
//   - "device": one shared, long-lived login for a POS tablet (BRIEF §5.3). Gets the
//     lowest-privilege role in the system ('device') — see ADR-010 for why that's
//     the actual security boundary, not a per-staff RLS role.
//   - "staff": a personal admin-portal login for an owner or manager. role must be
//     'owner' or 'manager' — cashiers use tablet PIN unlock, not their own login
//     (BRIEF §4 only lists Owner/Admin as web users).
//
// Callable only by an already-authenticated owner or manager — this file is the
// entire provisioning system for a one-store business; a self-service invite flow
// would be scope this project doesn't need (CLAUDE.md: don't build for hypothetical
// future requirements). The very first owner account is therefore a one-time manual
// step (`supabase functions invoke` with a service-role-authenticated bootstrap
// call), not something this function can do for itself.

import { createClient } from "npm:@supabase/supabase-js@2.47.10";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

interface ProvisionDeviceBody {
  kind: "device";
  storeId: string;
  deviceCode: string;
  label: string;
}

interface ProvisionStaffBody {
  kind: "staff";
  storeId: string;
  fullName: string;
  email: string;
  role: "owner" | "manager";
}

/**
 * A counter cashier. Deliberately has **no** auth account: they unlock the
 * tablet with a locally-verified PIN and never sign in anywhere (ADR-010), so
 * there is nothing to invite and no password to set.
 *
 * `pinHash` arrives already hashed by the caller, so the raw PIN never crosses
 * the wire or reaches a server log. The hash is checked for shape here; its
 * cost factor is packages/core's business (ADR-013).
 */
interface ProvisionCashierBody {
  kind: "cashier";
  storeId: string;
  fullName: string;
  pinHash: string;
}

/** Replace a staff member's PIN — the same hash-on-the-client rule applies. */
interface SetPinBody {
  kind: "set_pin";
  storeId: string;
  staffId: string;
  pinHash: string;
}

/** Someone has left. Deactivated, never deleted — their sales must still reconcile. */
interface DeactivateStaffBody {
  kind: "deactivate_staff";
  storeId: string;
  staffId: string;
}

/**
 * Kill a tablet's access — the answer to "it was stolen".
 *
 * Deletes the auth identity rather than rotating its password: the threat is a
 * refresh token already extracted from the device, and only removing the user
 * reliably invalidates every outstanding token for it. The `devices` row is
 * kept and merely unlinked, so the receipts it issued still resolve; the tablet
 * is re-provisioned as a new identity when it comes back.
 */
interface RevokeDeviceBody {
  kind: "revoke_device";
  storeId: string;
  deviceId: string;
}

/**
 * Rotate the password on a tablet we still trust. Revoke is the security
 * action; this is the "the password was lost" one, and it keeps the device's
 * identity — and therefore its receipt-number prefix — intact.
 */
interface ResetDevicePasswordBody {
  kind: "reset_device_password";
  storeId: string;
  deviceId: string;
}

type ProvisionBody =
  | ResetDevicePasswordBody
  | RevokeDeviceBody
  | ProvisionDeviceBody
  | ProvisionStaffBody
  | ProvisionCashierBody
  | SetPinBody
  | DeactivateStaffBody;

/** bcrypt, any standard variant, at any cost — shape only, not strength. */
const BCRYPT_HASH = /^\$2[abxy]?\$\d{2}\$[./A-Za-z0-9]{53}$/;

/**
 * A device password: 20 characters, one from each class, uniformly random.
 *
 * This is read off a screen and typed by hand into a tablet exactly once, then
 * exchanged for a session that lives in secure storage. Two consequences shape
 * the alphabet.
 *
 * Ambiguous glyphs are excluded — 0/O, 1/l/I. On a tablet keyboard, in a shop,
 * a character that cannot be told apart from another is a failed setup and a
 * second trip to the counter. Dropping six symbols costs about four bits; the
 * remaining alphabet still gives roughly 121 bits over 20 characters, which is
 * far past anything brute force reaches.
 *
 * Characters are drawn by rejection sampling rather than `% alphabet.length`.
 * Modulo folds 256 unevenly onto a 68-character alphabet, making the first
 * characters measurably likelier — a small bias, but a free one to avoid.
 *
 * The class guarantee is for the humans who audit this, not for strength: a
 * uniformly random draw already lands one of each with overwhelming
 * probability. Shuffling afterwards keeps the guaranteed characters from
 * sitting in fixed positions, which would leak their classes.
 */
const PASSWORD_LENGTH = 20;
const LOWER = "abcdefghijkmnpqrstuvwxyz";   // no l, o
const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";   // no I, O
const DIGITS = "23456789";                   // no 0, 1
const SYMBOLS = "!@#$%^&*?+=-";

function pick(alphabet: string): string {
  // Reject anything in the ragged tail so every character is equally likely.
  const limit = 256 - (256 % alphabet.length);
  const byte = new Uint8Array(1);
  for (;;) {
    crypto.getRandomValues(byte);
    if (byte[0] < limit) return alphabet[byte[0] % alphabet.length];
  }
}

function randomPassword(): string {
  const all = LOWER + UPPER + DIGITS + SYMBOLS;
  const chars = [pick(LOWER), pick(UPPER), pick(DIGITS), pick(SYMBOLS)];
  while (chars.length < PASSWORD_LENGTH) chars.push(pick(all));

  // Fisher-Yates with unbiased indices, so the four guaranteed characters do
  // not stay at the front.
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const limit = 256 - (256 % (i + 1));
    const byte = new Uint8Array(1);
    do {
      crypto.getRandomValues(byte);
    } while (byte[0] >= limit);
    const j = byte[0] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

/**
 * The admin portal calls this from a browser, which makes every request
 * cross-origin: the page is on Vercel (or localhost in development), the
 * function is on supabase.co. Sending an Authorization header makes it a
 * non-simple request, so the browser first sends an OPTIONS preflight — and
 * without these headers it never sends the POST at all. supabase-js reports
 * that as "Failed to send a request to the Edge Function", which reads like the
 * function is down rather than like a missing header.
 *
 * This was `*`, on the reasoning that access control is the caller's JWT and
 * the owner check below, so an origin allowlist added no security. That is
 * right about *sending* a request and wrong about *reading* the reply: this
 * function answers a device provision with a plaintext password, and with `*`
 * any origin that can make the call can also read that body. An allowlist does
 * not stop a stolen token being used — CORS is a browser rule and curl ignores
 * it — but it does stop a page on another origin from reading a credential out
 * of a response.
 *
 * Vercel preview deployments were the reason not to do this: each gets its own
 * generated hostname. They match a pattern rather than needing to be listed.
 */
const ALLOWED_ORIGIN_EXACT = new Set([
  "https://ebc-gowns-pos-admin.vercel.app",
  // Vite's dev server. Browsers treat these as different origins, so both.
  "http://localhost:5173",
  "http://127.0.0.1:5173",
]);

/** Vercel preview deployments: ebc-gowns-pos-admin-<generated>.vercel.app */
const ALLOWED_ORIGIN_PATTERN = /^https:\/\/ebc-gowns-pos-admin-[a-z0-9-]+\.vercel\.app$/;

function isAllowedOrigin(origin: string): boolean {
  return ALLOWED_ORIGIN_EXACT.has(origin) || ALLOWED_ORIGIN_PATTERN.test(origin);
}

/**
 * Headers for one request's origin.
 *
 * A request with no Origin header is not a browser request — curl, or the
 * Supabase CLI during setup — and gets no CORS headers rather than being
 * refused: CORS constrains browsers, and inventing a block here would only
 * break the bootstrap path while stopping no attacker.
 *
 * An origin that is present but not allowed gets the reply without
 * Access-Control-Allow-Origin, which is what makes the browser withhold the
 * body from the calling page. `Vary: Origin` keeps any cache in front of this
 * from serving one origin's answer to another.
 */
function corsHeaders(req: Request): Record<string, string> {
  const base: Record<string, string> = {
    // x-active-store is on this list because the admin client attaches it to
    // *every* request once a branch is selected, edge function calls included.
    // A preflight that does not allow it is rejected by the browser, and
    // supabase-js reports that as "Failed to send a request to the Edge
    // Function" — which names the symptom and hides the cause. It also means the
    // failure only appears once someone picks a branch, so it looks like a
    // regression in whatever they did next.
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-active-store",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
  const origin = req.headers.get("Origin");
  if (origin !== null && isAllowedOrigin(origin)) {
    base["Access-Control-Allow-Origin"] = origin;
  }
  return base;
}

function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  // Preflight must answer before any auth check — the browser sends it without
  // credentials, so rejecting it as unauthenticated blocks the real request.
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(req) });
  }

  if (req.method !== "POST") {
    return json(req, { error: "POST only" }, 405);
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) {
    return json(req, { error: "Missing Authorization header" }, 401);
  }

  // Verify the caller with their own token (anon key + their JWT) before doing
  // anything privileged — this client can only see what RLS lets the caller see.
  const callerClient = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authHeader } },
  });
  const {
    data: { user: caller },
    error: callerError,
  } = await callerClient.auth.getUser();

  if (callerError || !caller) {
    return json(req, { error: "Invalid session" }, 401);
  }

  const callerRole = caller.app_metadata?.role;
  const callerStoreId = caller.app_metadata?.store_id;
  if (callerRole !== "owner" && callerRole !== "manager") {
    return json(req, { error: "Only an owner or manager may provision an account" }, 403);
  }

  const body = (await req.json()) as ProvisionBody;

  // An owner reaches every branch (ADR-015), so they may provision for any of
  // them — otherwise a second shop can never get its first manager or tablet,
  // and there is no other door: this function is the only way to mint an
  // account, by design.
  //
  // A manager stays pinned to their own store. Their JWT is the whole of their
  // authority, and letting them name a store would make a request body the
  // thing that decides which shop they can staff.
  if (callerRole !== "owner" && body.storeId !== callerStoreId) {
    return json(req, { error: "Cannot provision an account for a different store" }, 403);
  }

  // manage_staff is owner-only per packages/core/auth.ts's capability map — a
  // manager may not create, re-PIN or retire another staff member. RLS alone
  // would let any store-scoped session write `staff`, so this check is the one
  // that actually holds the line.
  const staffManagement = ["staff", "cashier", "set_pin", "deactivate_staff", "revoke_device", "reset_device_password"];
  if (staffManagement.includes(body.kind) && callerRole !== "owner") {
    return json(req, { error: "Only an owner may manage staff" }, 403);
  }

  const adminClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

  // An owner may provision for any branch, but only a real one: the store id
  // arrives in the request body, so it is checked against the table rather than
  // trusted. A manager was already pinned to their own store above.
  if (callerRole === "owner") {
    const { data: branch, error: branchError } = await adminClient
      .from("stores")
      .select("id")
      .eq("id", body.storeId)
      .maybeSingle();
    if (branchError) {
      return json(req, { error: `Could not check the branch: ${branchError.message}` }, 500);
    }
    if (!branch) {
      return json(req, { error: "No such branch" }, 404);
    }
  }

  /**
   * Rotate a tablet's password without touching its identity.
   *
   * Distinct from revoke, which deletes the auth user outright. Revoke is for a
   * device you no longer trust; this is for one you still do and whose password
   * has been lost — the sheet it was written on, or a tablet being set up again
   * after a factory reset.
   *
   * Keeping the same auth user and the same devices row matters: device_code
   * prefixes every receipt number that till has issued, so a replacement
   * identity would either restart that sequence or collide with it. The old
   * password stops working the moment this returns.
   */
  if (body.kind === "reset_device_password") {
    const { data: device, error: lookupError } = await adminClient
      .from("devices")
      .select("id, auth_user_id, device_code, label")
      .eq("id", body.deviceId)
      .eq("store_id", body.storeId)
      .single();

    if (lookupError || !device) {
      return json(req, { error: "No such tablet in this branch" }, 404);
    }
    if (!device.auth_user_id) {
      return json(req, { error: "That tablet has no login to reset — provision it instead" }, 409);
    }

    const { error: updateError } = await adminClient.auth.admin.updateUserById(device.auth_user_id, {
      password,
    });
    if (updateError) {
      return json(req, { error: `Could not reset the password: ${updateError.message}` }, 500);
    }

    const email = `device+${device.device_code.toLowerCase()}@${body.storeId}.device.internal`;
    return json(req, { email, password, userId: device.auth_user_id });
  }

  if (body.kind === "revoke_device") {
    const { data: device, error: lookupError } = await adminClient
      .from("devices")
      .select("id, auth_user_id")
      .eq("id", body.deviceId)
      .eq("store_id", body.storeId)
      .single();
    if (lookupError || !device) return json(req, { error: "Device not found" }, 404);

    // Unlink first. If deleting the auth user then fails, the tablet is already
    // cut off from this store's data by useThisDevice's lookup — better to fail
    // in the safe direction.
    const { error: unlinkError } = await adminClient
      .from("devices")
      .update({ auth_user_id: null, is_active: false })
      .eq("id", body.deviceId);
    if (unlinkError) return json(req, { error: unlinkError.message }, 500);

    if (device.auth_user_id) {
      const { error: deleteError } = await adminClient.auth.admin.deleteUser(device.auth_user_id);
      if (deleteError) {
        return json(
          req,
          { error: `Device unlinked, but its login could not be deleted: ${deleteError.message}` },
          500,
        );
      }
    }
    return json(req, { ok: true });
  }

  if (body.kind === "cashier" || body.kind === "set_pin") {
    if (!BCRYPT_HASH.test(body.pinHash)) {
      // A raw PIN posted here by mistake must never be stored as if it were a
      // hash — that would make every PIN readable to anyone who can read the row.
      return json(req, { error: "pinHash must be a bcrypt hash, not a raw PIN" }, 400);
    }
  }

  if (body.kind === "cashier") {
    const { data: created, error } = await adminClient
      .from("staff")
      .insert({
        store_id: body.storeId,
        full_name: body.fullName,
        role: "cashier",
        pin_hash: body.pinHash,
      })
      .select("id")
      .single();
    if (error) return json(req, { error: error.message }, 500);
    return json(req, { staffId: created.id });
  }

  if (body.kind === "set_pin") {
    const { error } = await adminClient
      .from("staff")
      .update({ pin_hash: body.pinHash })
      .eq("id", body.staffId)
      .eq("store_id", body.storeId);
    if (error) return json(req, { error: error.message }, 500);
    return json(req, { ok: true });
  }

  if (body.kind === "deactivate_staff") {
    const { error } = await adminClient
      .from("staff")
      .update({ is_active: false })
      .eq("id", body.staffId)
      .eq("store_id", body.storeId);
    if (error) return json(req, { error: error.message }, 500);
    return json(req, { ok: true });
  }

  const password = randomPassword();

  if (body.kind === "device") {
    const email = `device+${body.deviceCode.toLowerCase()}@${body.storeId}.device.internal`;
    const { data: created, error: createError } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      app_metadata: { store_id: body.storeId, role: "device" },
    });
    if (createError || !created.user) {
      return json(req, { error: createError?.message ?? "Failed to create device account" }, 500);
    }

    // Upsert rather than require a pre-existing row: there is no seed data
    // (CLAUDE.md rule 1), so the devices row for a brand-new tablet doesn't exist
    // until this call creates it alongside the login.
    const { error: deviceError } = await adminClient
      .from("devices")
      .upsert(
        {
          store_id: body.storeId,
          device_code: body.deviceCode,
          label: body.label,
          auth_user_id: created.user.id,
        },
        { onConflict: "store_id,device_code" },
      );

    if (deviceError) {
      return json(req, { error: `Account created but devices row not linked: ${deviceError.message}` }, 500);
    }

    // Password is returned exactly once — the admin types it into the tablet's
    // one-time device-setup screen (apps/pos), which then persists the resulting
    // session in expo-secure-store and never needs the password again.
    return json(req, { email, password, userId: created.user.id });
  }

  const { data: created, error: createError } = await adminClient.auth.admin.inviteUserByEmail(
    body.email,
    { data: { full_name: body.fullName } },
  );
  if (createError || !created.user) {
    return json(req, { error: createError?.message ?? "Failed to invite staff account" }, 500);
  }

  const { error: metaError } = await adminClient.auth.admin.updateUserById(created.user.id, {
    app_metadata: { store_id: body.storeId, role: body.role },
  });
  if (metaError) {
    return json(req, { error: `Invited but app_metadata not set: ${metaError.message}` }, 500);
  }

  // The staff row itself: pin_hash stays null — owners/managers authenticate with
  // their personal login (ADR-010), not a tablet PIN.
  const { error: staffError } = await adminClient.from("staff").insert({
    store_id: body.storeId,
    full_name: body.fullName,
    role: body.role,
    auth_user_id: created.user.id,
  });
  if (staffError) {
    return json(req, { error: `Invited but staff row not created: ${staffError.message}` }, 500);
  }

  return json(req, { email: body.email, userId: created.user.id, invited: true });
});
