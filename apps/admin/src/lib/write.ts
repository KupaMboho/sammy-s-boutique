import { type SyncTable, toRemotePayload } from "@sammys/sync";
import { v7 as uuidv7 } from "uuid";
import type { Membership } from "./membership";

/** Every change the website makes is tagged with this device id. */
export const WEB_DEVICE_ID = "web";

export interface WebMutation {
  readonly id: string;
  readonly table: SyncTable;
  readonly op: "insert" | "update";
  readonly payload: Record<string, unknown>;
}

export interface WriteContext {
  /** One clock reading per action, shared by every row it writes. */
  readonly now: string;
  readonly newId: () => string;
  readonly membership: Pick<Membership, "staffId" | "serverHasRoles">;
}

export function writeContext(membership: Membership, now = new Date()): WriteContext {
  return { now: now.toISOString(), newId: () => uuidv7(), membership };
}

/**
 * A new row with the shared columns (rule 6). Flags are 0/1 like on the device;
 * the payload is converted to booleans for the server here.
 */
export function insertOf(
  ctx: WriteContext,
  table: SyncTable,
  row: Record<string, unknown> & { readonly id?: string },
): WebMutation {
  const payload: Record<string, unknown> = {
    id: row.id ?? ctx.newId(),
    created_at: ctx.now,
    updated_at: ctx.now,
    deleted_at: null,
    device_id: WEB_DEVICE_ID,
    ...(ctx.membership.serverHasRoles ? { staff_id: ctx.membership.staffId } : {}),
    ...row,
  };
  return { id: ctx.newId(), table, op: "insert", payload: toRemotePayload(table, payload) };
}

/**
 * Some columns of an existing row, plus `updated_at`, exactly like the app's
 * updateRow: the server keeps the newest write (last-write-wins).
 */
export function updateOf(
  ctx: WriteContext,
  table: SyncTable,
  id: string,
  changes: Record<string, unknown>,
): WebMutation {
  const payload = { ...changes, id, updated_at: ctx.now };
  return { id: ctx.newId(), table, op: "update", payload: toRemotePayload(table, payload) };
}

export interface PushResult {
  readonly id: string;
  readonly ok: boolean;
  readonly error?: string;
}

export class WriteError extends Error {
  override name = "WriteError";
}

/** The first failure in a sync_push answer, in words a person can act on. */
export function firstFailure(
  mutations: readonly WebMutation[],
  results: readonly PushResult[],
): string | null {
  for (const m of mutations) {
    const result = results.find((r) => r.id === m.id);
    if (!result) return "The server did not answer for every change. Reload and check.";
    if (!result.ok) {
      if (result.error?.includes("row-level security")) {
        return "Your role is not allowed to make this change.";
      }
      return result.error ?? "The server refused a change.";
    }
  }
  return null;
}
