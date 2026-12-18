/**
 * The server schema guard (PLAN.md Phase 5: "RLS on all tables + CI guard").
 *
 * The device schema (apps/mobile/lib/db/schema.ts) and the Supabase migrations
 * (supabase/migrations/*.sql) are written by hand in two places. Every way they can
 * drift breaks sync quietly: a column the server lacks makes every push of that
 * table fail; a timestamp column the pull does not normalise sorts wrongly on the
 * device; a table without RLS is readable by any signed-in user. So both files are
 * read as text and checked against each other and against the sync package's maps.
 */

import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BOOLEAN_COLUMNS, SERVER_ONLY_COLUMNS, TIMESTAMP_COLUMNS } from "./rows";
import { TABLE_CONFLICT_RULE, type SyncTable } from "./types";

const ROOT = new URL("../../../", import.meta.url);
const DEVICE_SCHEMA = readFileSync(
  fileURLToPath(new URL("apps/mobile/lib/db/schema.ts", ROOT)),
  "utf8",
);
const MIGRATIONS_DIR = fileURLToPath(new URL("supabase/migrations/", ROOT));
const SERVER_SQL = readdirSync(MIGRATIONS_DIR)
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((f) => readFileSync(`${MIGRATIONS_DIR}${f}`, "utf8"))
  .join("\n");

const SYNC_TABLES = Object.keys(TABLE_CONFLICT_RULE) as SyncTable[];

type Columns = Map<string, string>;

/** Splits a create-table body at top-level commas; returns column name → type. */
function parseColumns(body: string): Columns {
  const items: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of body.replace(/--[^\n]*/g, "")) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      items.push(current);
      current = "";
    } else current += ch;
  }
  items.push(current);

  const columns: Columns = new Map();
  for (const raw of items) {
    const item = raw.replace(/--[^\n]*/g, "").trim();
    const match = /^"?([a-z_][a-z0-9_]*)"?\s+([a-z]+)/i.exec(item);
    if (!match) continue;
    const [, name, type] = match;
    if (["check", "unique", "primary", "constraint", "foreign"].includes(name!.toLowerCase()))
      continue;
    columns.set(name!, type!.toLowerCase());
  }
  return columns;
}

function parseTables(source: string, prefix: string): Map<string, Columns> {
  const tables = new Map<string, Columns>();
  const create = new RegExp(`create\\s+table\\s+${prefix}([a-z_][a-z0-9_]*)\\s*\\(`, "gi");
  for (const match of source.matchAll(create)) {
    let depth = 1;
    let i = match.index! + match[0].length;
    const start = i;
    while (depth > 0 && i < source.length) {
      if (source[i] === "(") depth++;
      if (source[i] === ")") depth--;
      i++;
    }
    tables.set(match[1]!, parseColumns(source.slice(start, i - 1)));
  }
  const alter = new RegExp(
    `alter\\s+table\\s+${prefix}([a-z_][a-z0-9_]*)\\s+add\\s+column\\s+([a-z_][a-z0-9_]*)\\s+([a-z]+)`,
    "gi",
  );
  for (const match of source.matchAll(alter)) {
    tables.get(match[1]!)?.set(match[2]!, match[3]!.toLowerCase());
  }
  return tables;
}

const SHARED_DEVICE = /const SHARED = `([^`]*)`/.exec(DEVICE_SCHEMA)![1]!;
const device = parseTables(DEVICE_SCHEMA.replaceAll("${SHARED}", SHARED_DEVICE), "");
const server = parseTables(SERVER_SQL, "public\\.");

/** The array literal after `name`, from the latest migration that defines it. */
function sqlArray(name: string): string[] {
  const matches = [...SERVER_SQL.matchAll(new RegExp(`${name}[^\\[]*\\[([^\\]]*)\\]`, "gi"))];
  const match = matches[matches.length - 1];
  if (!match) throw new Error(`no array for ${name}`);
  return [...match[1]!.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]!);
}

describe("the server schema", () => {
  it("parsed both schemas at all", () => {
    expect(device.get("sales")?.has("closed_at")).toBe(true);
    expect(server.get("sales")?.has("closed_at")).toBe(true);
    expect(server.size).toBe(SYNC_TABLES.length);
  });

  it("has exactly the synced tables", () => {
    expect([...server.keys()].sort()).toEqual([...SYNC_TABLES].sort());
  });

  it.each(SYNC_TABLES)("%s has the device's columns plus owner_id and server_updated_at", (t) => {
    const deviceColumns = [...(device.get(t)?.keys() ?? [])].sort();
    const serverColumns = [...(server.get(t)?.keys() ?? [])]
      .filter((c) => !(SERVER_ONLY_COLUMNS as readonly string[]).includes(c))
      .sort();
    expect(serverColumns).toEqual(deviceColumns);
    for (const c of SERVER_ONLY_COLUMNS) expect(server.get(t)?.has(c), c).toBe(true);
  });

  it.each(SYNC_TABLES)("%s: every server timestamp and boolean is converted on pull", (t) => {
    const columns = server.get(t)!;
    const timestamps = [...columns]
      .filter(([c, type]) => type === "timestamptz" && c !== "server_updated_at")
      .map(([c]) => c)
      .sort();
    expect(timestamps).toEqual(
      ["created_at", "updated_at", "deleted_at", ...(TIMESTAMP_COLUMNS[t] ?? [])].sort(),
    );
    const booleans = [...columns].filter(([, type]) => type === "boolean").map(([c]) => c);
    expect(booleans.sort()).toEqual([...(BOOLEAN_COLUMNS[t] ?? [])].sort());
  });

  it("lists the same tables in sync_tables(), which gates RLS, grants and the RPCs", () => {
    expect(
      sqlArray(
        "returns text\\[\\]\\s+language sql immutable set search_path = '' as \\$\\$\\s+select array",
      ).sort(),
    ).toEqual([...SYNC_TABLES].sort());
  });

  it("turns on row-level security for every listed table", () => {
    expect(SERVER_SQL).toMatch(/foreach tbl in array private\.sync_tables\(\) loop/);
    expect(SERVER_SQL).toMatch(/alter table public\.%I enable row level security/);
    expect(SERVER_SQL).toMatch(/alter table public\.staff enable row level security/);
    expect(SERVER_SQL).not.toMatch(/grant[^;]*delete[^;]*to authenticated/i);
    expect(SERVER_SQL).not.toMatch(/to anon\b/i);
  });

  it("checks the business and the role on every read and write (ADR-018)", () => {
    const roles = SERVER_SQL.slice(SERVER_SQL.lastIndexOf("Security rules by role"));
    expect(roles).toMatch(/foreach tbl in array private\.sync_tables\(\) loop/);
    expect(roles).toMatch(/drop policy if exists %I on public\.%I/);
    for (const command of ["select", "insert", "update"]) {
      expect(roles).toMatch(new RegExp(`for ${command} to authenticated`));
    }
    expect(roles.match(/owner_id = \(select private\.my_business\(\)\)/g)?.length).toBe(4);
    expect(roles).toMatch(/alter column owner_id set default private\.my_business\(\)/);
    // Settings, the exchange rate and staff are the owner's alone.
    expect(roles).toMatch(/when tbl in \('settings', 'fx_rates', 'staff'\) then owner_only/);
  });

  it("only lets the who-am-I helpers read past the rules, and only for the caller", () => {
    const definers = [
      ...SERVER_SQL.matchAll(/create function (\S+)\([^)]*\)[^$]*security definer[\s\S]*?\$\$;/g),
    ];
    expect(definers.map((d) => d[1]).sort()).toEqual(
      [
        "private.my_business",
        "private.my_role",
        // Reads auth.mfa_factors, which API roles cannot (ADR-020); only the caller's own.
        "private.mfa_satisfied",
      ].sort(),
    );
    for (const d of definers) expect(d[0]).toMatch(/auth\.uid\(\)/);
    // None of them is reachable through the API.
    for (const d of definers) expect(d[1]).toMatch(/^private\./);
  });

  it("makes every synced table refuse a password-only session once codes are on (ADR-020)", () => {
    const mfa = SERVER_SQL.slice(
      SERVER_SQL.lastIndexOf("Two-step sign-in, enforced by the server"),
    );
    // One loop over the synced table list, so a table added later is covered too.
    expect(mfa).toMatch(/foreach tbl in array private\.sync_tables\(\) loop/);
    expect(mfa).toMatch(/as restrictive for all to authenticated/);
    expect(mfa).toMatch(/using \(\(select private\.mfa_satisfied\(\)\)\)/);
    expect(mfa).toMatch(/with check \(\(select private\.mfa_satisfied\(\)\)\)/);
    expect(mfa).toMatch(/'aal2'/);
    expect(mfa).toMatch(/f\.status = 'verified'/);
  });

  it("applies the conflict rule the sync package expects to each table", () => {
    const rule = (r: string) => SYNC_TABLES.filter((t) => TABLE_CONFLICT_RULE[t] === r).sort();
    expect(sqlArray("insert_only text\\[\\] :=").sort()).toEqual(rule("insert_only"));
    expect(sqlArray("forward_status text\\[\\] :=").sort()).toEqual(rule("forward_status_only"));
  });

  it("runs the sync functions as the caller, so RLS applies inside them", () => {
    for (const fn of ["sync_push", "sync_pull", "sync_changed_tables"]) {
      const body = new RegExp(`create function public\\.${fn}\\([\\s\\S]*?\\$\\$;`).exec(
        SERVER_SQL,
      )?.[0];
      expect(body, fn).toBeDefined();
      expect(body, fn).toMatch(/security invoker/);
      expect(body, fn).not.toMatch(/security definer/);
    }
  });
});
