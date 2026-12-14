// Flat ESLint config for the whole workspace (kept from the EBC POS).
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/build/**",
      "**/.expo/**",
      "**/.expo-export-check/**",
      "**/.turbo/**",
      "**/coverage/**",
      "**/node_modules/**",
      "**/expo-env.d.ts",
      "packages/core/seed/products.ts",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      // "No `any` without a comment explaining why": the bare case is an error.
      "@typescript-eslint/no-explicit-any": "error",
    },
  },
  {
    files: ["apps/mobile/**/*.{ts,tsx}"],
    languageOptions: { globals: { ...globals.node } },
    plugins: { "react-hooks": reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  {
    files: ["apps/admin/**/*.{ts,tsx}"],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { "react-hooks": reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  {
    // Edge Functions run on Deno, deployed with the Supabase CLI.
    files: ["supabase/functions/**/*.ts"],
    languageOptions: { globals: { Deno: "readonly" } },
  },
  {
    files: ["packages/**/*.ts", "scripts/**/*.mjs", "apps/web/**/*.mjs"],
    languageOptions: { globals: globals.node },
  },
);
