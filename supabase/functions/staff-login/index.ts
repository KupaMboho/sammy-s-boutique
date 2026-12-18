/**
 * Staff logins for the admin website (ADR-018).
 *
 * The owner gives a staff member a login without any email being sent: Supabase's
 * built-in mailer only delivers to the project's own team, and a mail service
 * would be a new paid dependency. The owner chooses a starting password and tells
 * it to the person, who can change it on the website.
 *
 *   { action: "create", staffId, password }   makes the login for the row's email
 *   { action: "set_password", staffId, password }   resets a staff login's password
 *
 * Only the owner may call it, and only for staff rows of their own business:
 * the row is read with the caller's own rights (row-level security), and the
 * caller's role comes from my_membership().
 *
 * Logins it creates carry the business in app_metadata (which users cannot edit).
 * A password reset only touches a login with that mark for the caller's business,
 * so a staff row pointed at someone else's login cannot be used to take it over.
 */

import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

/** Same rule as the Auth settings and @sammys/core passwordProblem(). */
const MIN_PASSWORD = 8;
const passwordProblem = (password: string): string | null =>
  password.length < MIN_PASSWORD
    ? `The password needs at least ${MIN_PASSWORD} characters.`
    : !/[A-Za-z]/.test(password) || !/\d/.test(password)
      ? "Use letters and numbers together."
      : null;

const answer = (body: Record<string, unknown>, status = 200) =>
  Response.json(body, { status, headers: CORS });

const handler = withSupabase({ auth: "user" }, async (req, ctx) => {
  if (req.method !== "POST") return answer({ error: "Use POST." }, 405);

  let body: { action?: unknown; staffId?: unknown; password?: unknown };
  try {
    body = await req.json();
  } catch {
    return answer({ error: "Send JSON." }, 400);
  }
  const { action, staffId, password } = body;
  if (action !== "create" && action !== "set_password") {
    return answer({ error: "Unknown action." }, 400);
  }
  if (typeof staffId !== "string" || typeof password !== "string") {
    return answer({ error: "Missing staff member or password." }, 400);
  }
  const problem = passwordProblem(password);
  if (problem) return answer({ error: problem }, 400);

  const { data: me, error: meError } = await ctx.supabase.rpc("my_membership");
  if (meError || me?.role !== "owner" || typeof me.business_id !== "string") {
    return answer({ error: "Only the owner can manage staff logins." }, 403);
  }
  const businessId: string = me.business_id;

  const { data: staff, error: staffError } = await ctx.supabase
    .from("staff")
    .select("id, email, user_id, is_active, deleted_at")
    .eq("id", staffId)
    .maybeSingle();
  if (staffError || !staff || staff.deleted_at !== null) {
    return answer({ error: "That staff member was not found." }, 404);
  }

  if (action === "set_password") {
    if (!staff.user_id) return answer({ error: "This staff member has no login yet." }, 400);
    const { data: target, error: targetError } = await ctx.supabaseAdmin.auth.admin.getUserById(
      staff.user_id,
    );
    if (targetError || target.user?.app_metadata?.business_id !== businessId) {
      return answer(
        { error: "This login was not made here, so its password can't be changed here." },
        403,
      );
    }
    const { error } = await ctx.supabaseAdmin.auth.admin.updateUserById(staff.user_id, {
      password,
    });
    if (error) return answer({ error: "Could not change the password." }, 500);
    return answer({ ok: true });
  }

  if (staff.user_id) return answer({ error: "This staff member already has a login." }, 400);
  if (!staff.is_active) return answer({ error: "Switch the staff member back on first." }, 400);
  const email = typeof staff.email === "string" ? staff.email.trim().toLowerCase() : "";
  if (!email.includes("@")) return answer({ error: "Add the staff member's email first." }, 400);

  const { data: created, error: createError } = await ctx.supabaseAdmin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { business_id: businessId, staff_id: staff.id },
  });
  if (createError || !created.user) {
    const taken = createError?.message.toLowerCase().includes("already");
    return answer(
      { error: taken ? "That email already has a login." : "Could not create the login." },
      taken ? 409 : 500,
    );
  }

  // Link the login to the staff row. updated_at moves forward so the devices'
  // last-write-wins rule takes it and they learn about the link on their next pull.
  const { error: linkError } = await ctx.supabaseAdmin
    .from("staff")
    .update({ user_id: created.user.id, updated_at: new Date().toISOString() })
    .eq("id", staff.id);
  if (linkError) {
    await ctx.supabaseAdmin.auth.admin.deleteUser(created.user.id);
    return answer({ error: "Could not link the login. Nothing was changed." }, 500);
  }
  return answer({ ok: true });
});

export default {
  fetch: async (req: Request) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
    const res = await handler(req);
    const headers = new Headers(res.headers);
    for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
    return new Response(res.body, { status: res.status, headers });
  },
};
