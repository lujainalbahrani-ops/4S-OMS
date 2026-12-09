"use strict";

const js = require("@eslint/js");
const globals = require("globals");

const sharedRules = {
  "no-undef": "error",
  "no-unused-vars": ["warn", { argsIgnorePattern: "^_", caughtErrors: "none" }],
  eqeqeq: ["error", "always"],
  "no-var": "off",
  "prefer-const": "warn",
  "no-console": "off",
};

module.exports = [
  {
    ignores: ["node_modules/**", "storage/**", "playwright-report/**", "test-results/**", "Installations_Tracking_Attachments/**",
      // Design mock-ups and user-manual build tools: not part of the app.
      "design-exploration/**", "user-manual/**"],
  },
  js.configs.recommended,
  {
    // Server, scripts and tests: Node.js CommonJS
    files: ["**/*.js", "**/*.cjs"],
    ignores: ["src/public/**"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "commonjs",
      globals: { ...globals.node },
    },
    rules: { ...sharedRules, "no-var": "error" },
  },
  {
    // Browser scripts: plain scripts (no modules, no bundler)
    files: ["src/public/**/*.js"],
    languageOptions: {
      ecmaVersion: 2020,
      sourceType: "script",
      globals: { ...globals.browser },
    },
    rules: sharedRules,
  },
];
