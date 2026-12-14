import { supabase } from "./supabase";

/** Calls the staff-login Edge Function (supabase/functions/staff-login). */
export async function staffLogin(
  action: "create" | "set_password",
  staffId: string,
  password: string,
): Promise<void> {
  const { data, error } = await supabase.functions.invoke("staff-login", {
    body: { action, staffId, password },
  });
  if (!error) return;
  // The function answers in words; a missing function means it is not deployed yet.
  let message = "Could not reach the staff login service. It may not be set up yet.";
  const context = (error as { context?: unknown }).context;
  if (context instanceof Response) {
    try {
      const body = (await context.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      // keep the general message
    }
  } else if (data && typeof data === "object" && "error" in data) {
    message = String((data as { error: unknown }).error);
  }
  throw new Error(message);
}
