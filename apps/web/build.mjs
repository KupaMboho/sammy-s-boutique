// Copies public/ to the workspace-root dist/ that vercel.json serves.
// No bundler: the install page is one static HTML file (ADR-008).
import { cpSync, rmSync } from "node:fs";

const out = new URL("../../dist/", import.meta.url);
rmSync(out, { recursive: true, force: true });
cpSync(new URL("./public/", import.meta.url), out, { recursive: true });
console.log("built dist/");
