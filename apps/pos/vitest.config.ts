import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

const stub = (name: string) => fileURLToPath(new URL(`./test/stubs/${name}`, import.meta.url));

/**
 * One React instance, or hooks do not work.
 *
 * react-test-renderer lives at the workspace root and resolves `react` there
 * (19.x); the POS app has its own React 18.3.1. Rendering a component from one
 * with a renderer from the other gives a null hook dispatcher — "Cannot read
 * properties of null (reading 'useState')" — which reads like a bug in the
 * component under test and is not.
 *
 * Both sides are pinned to the root copy, matching the root renderer. Nothing
 * in these components is version-specific (useState, useRef, forwardRef), so
 * this tests the same composition the app ships; the app itself still builds
 * and runs against its own React 18.
 */
const rootReact = (entry: string) =>
  fileURLToPath(new URL(`../../node_modules/react/${entry}`, import.meta.url));

export default defineConfig({
  esbuild: { jsx: "automatic" },
  resolve: {
    dedupe: ["react", "react-test-renderer"],
    alias: [
      { find: /^react$/, replacement: rootReact("index.js") },
      { find: /^react\/jsx-runtime$/, replacement: rootReact("jsx-runtime.js") },
      { find: /^react\/jsx-dev-runtime$/, replacement: rootReact("jsx-dev-runtime.js") },
      { find: /^react-native$/, replacement: stub("react-native.tsx") },
      // Native-only modules that would drag Flow-typed or ESM-only sources in.
      { find: /^react-native-get-random-values$/, replacement: stub("empty.ts") },
      { find: /^expo-sqlite$/, replacement: stub("expo-sqlite.ts") },
      { find: /^expo-print$/, replacement: stub("empty.ts") },
      { find: /^expo-sharing$/, replacement: stub("empty.ts") },
      { find: /^expo-router$/, replacement: stub("empty.ts") },
      { find: /^expo-status-bar$/, replacement: stub("empty.ts") },
      { find: /^@supabase\/supabase-js$/, replacement: stub("supabase-js.ts") },
      { find: /^@react-native-async-storage\/async-storage$/, replacement: stub("async-storage.ts") },
      { find: /^@react-native-community\/netinfo$/, replacement: stub("netinfo.ts") },
      { find: /^@expo\/vector-icons$/, replacement: stub("vector-icons.tsx") },
      { find: /^react-native-safe-area-context$/, replacement: stub("safe-area.tsx") },
    ],
  },
  test: {
    // react-test-renderer is CommonJS: without inlining it, Vitest leaves its
    // internal `require("react")` to Node, which walks up to the root React 19
    // and the alias above never applies.
    server: { deps: { inline: [/react-test-renderer/] } },
    environment: "node",
    setupFiles: ["./test/setup.ts"],
    include: ["test/**/*.test.tsx", "test/**/*.test.ts"],
  },
});
