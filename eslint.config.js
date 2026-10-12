import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import vitest from "@vitest/eslint-plugin";
import tsdoc from "eslint-plugin-tsdoc";

export default tseslint.config(
  // Base JS rules
  js.configs.recommended,

  // TypeScript rules
  ...tseslint.configs.recommended,

  // React hooks
  {
    plugins: { "react-hooks": reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },

  // Vitest
  {
    files: ["**/__tests__/**/*.ts", "**/*.test.ts"],
    plugins: { vitest },
    rules: vitest.configs.recommended.rules,
  },

  // TSDoc
  {
    plugins: { tsdoc },
    rules: {
      "tsdoc/syntax": "warn",
    },
  },

  // Ignore patterns
  {
    ignores: [
      "build/",
      "node_modules/",
      "app/lab/",
      ".react-router/",
      ".wrangler/",
      "*.config.js",
      "worker-configuration.d.ts",
    ],
  }
);
