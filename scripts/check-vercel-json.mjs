#!/usr/bin/env node
/**
 * Checks vercel.json for keys Vercel's schema does not allow.
 *
 * A bad vercel.json is rejected when the deployment is created, before any
 * build runs — so there is no build log, and the only clue is an ERROR state
 * in the dashboard. A stray "_comment" key inside a rewrite cost a deploy
 * exactly that way: the schema sets additionalProperties:false nearly
 * everywhere, so any unrecognised key is fatal.
 *
 * Deliberately not a full JSON Schema validator. Vercel's published schema
 * declares draft-04 but uses draft-07 constructs, so it does not compile in
 * one piece, and pulling in a validator to work around someone else's broken
 * schema is not worth a dependency. Unknown keys are the failure that has
 * actually bitten, and they need nothing but a key comparison.
 *
 * Offline this passes rather than fails: it is a guard, not a gate.
 */
import { readFileSync } from "node:fs";

const SCHEMA_URL = "https://openapi.vercel.sh/vercel.json";

const doc = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));

let schema;
try {
  const res = await fetch(SCHEMA_URL, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  schema = await res.json();
} catch (error) {
  console.log(`vercel.json: skipped, could not fetch the schema (${error.message})`);
  process.exit(0);
}

const problems = [];

/**
 * Walks a value against its subschema, reporting keys the schema forbids.
 *
 * Only follows the parts of JSON Schema this file's shape actually uses —
 * properties, items, and the anyOf/oneOf branches. A value that matches none
 * of several branches is left alone rather than guessed at: reporting the
 * wrong branch's complaint would be worse than saying nothing.
 */
function walk(value, node, path) {
  if (!node || typeof node !== "object" || value === null || typeof value !== "object") return;

  const branches = node.anyOf ?? node.oneOf;
  if (branches) {
    // Report only if exactly one branch is plausible; otherwise stay quiet.
    const objectBranches = branches.filter((b) => b && typeof b === "object" && b.properties);
    if (objectBranches.length === 1) walk(value, objectBranches[0], path);
    return;
  }

  if (Array.isArray(value)) {
    if (node.items) value.forEach((item, i) => walk(item, node.items, `${path}[${i}]`));
    return;
  }

  if (node.properties && node.additionalProperties === false) {
    for (const key of Object.keys(value)) {
      if (!(key in node.properties)) {
        problems.push(`${path ? `${path}.` : ""}${key} — not a property Vercel allows here`);
      }
    }
  }
  if (node.properties) {
    for (const [key, child] of Object.entries(value)) {
      if (node.properties[key]) walk(child, node.properties[key], path ? `${path}.${key}` : key);
    }
  }
}

walk(doc, schema, "");

if (problems.length === 0) {
  console.log("vercel.json: no keys Vercel would reject");
  process.exit(0);
}
console.error("vercel.json would be rejected by Vercel before the build even starts:");
for (const p of problems) console.error(`  - ${p}`);
process.exit(1);
