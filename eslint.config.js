// Flat ESLint config, shared across the whole workspace. One config file rather
// than one per package/app — apps and packages differ only in which globals and
// React rules apply, not in the underlying TypeScript rules.
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";

const REACT_RULES = {
  ...reactHooks.configs.recommended.rules,
};

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/build/**",
      "**/.expo/**",
      "**/.turbo/**",
      "**/coverage/**",
      "**/node_modules/**",
      "packages/db/src/generated/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      // CLAUDE.md: "No `any` without a comment explaining why" — this makes the bare
      // case a lint error rather than a convention someone has to remember.
      "@typescript-eslint/no-explicit-any": "error",
    },
  },
  {
    files: ["apps/admin/**/*.{ts,tsx}"],
    languageOptions: { globals: globals.browser },
    plugins: { "react-hooks": reactHooks },
    rules: REACT_RULES,
  },
  {
    files: ["apps/pos/**/*.{ts,tsx}"],
    languageOptions: { globals: { ...globals.node } },
    plugins: { "react-hooks": reactHooks },
    rules: REACT_RULES,
  },
  {
    files: ["packages/**/*.ts"],
    languageOptions: { globals: globals.node },
  },
  {
    // Metro/Babel config loaders require CommonJS — they don't support ESM config
    // files reliably. These are the one place `require()` is the platform, not a
    // style choice.
    files: ["apps/pos/{babel,metro,tailwind}.config.js"],
    languageOptions: { globals: globals.node, sourceType: "commonjs" },
    rules: {
      "@typescript-eslint/no-require-imports": "off",
    },
  },
);
