import cloudflare from "@cloudflare/oxlint-config";
import { defineConfig } from "oxlint";

import { PRESET_OVERRIDES, PRESET_RULES } from "./tools/checks/lint/preset-adjustments.ts";
import { requireTsconfigs } from "./tools/checks/lint/require-tsconfigs.ts";
requireTsconfigs();

const BOTH_TARGETS = ["src/core/**", "src/features/**", "src/http/**"];
const NODE_GLOBALS = ["process", "Buffer", "global", "__dirname", "__filename", "require"].map(
  (name) => ({
    name,
    message:
      "Node globals do not exist on the Worker or in the browser; src/core/, src/features/, src/http/ and web/ run there (docs/architecture/one-codebase-two-install-targets.md).",
  }),
);
const CORE_FETCH = {
  name: "fetch",
  message:
    "The core sends requests through the network port (ports.network) or ports.ai.request, which hold the rules for hosts and redirects.",
};
const WEB_FETCH = {
  name: "fetch",
  message:
    "The web app calls the server through web/src/base/calls.ts, which gives every read its deadline and makes every write name one (docs/architecture/web-app.md, Read and write deadlines).",
};
const PORT_PATTERNS = [
  {
    regex: "^(node|cloudflare):",
    message:
      "This code runs on both targets or in the browser; a runtime module belongs in an adapter under src/targets/ (docs/architecture/one-codebase-two-install-targets.md).",
  },
  {
    regex: "(^|[/#@])targets(/|$)",
    message: "Only a target entry imports an adapter and passes it in through createApp(ports).",
  },
];
const LIST_MODULE = "src/core/kernel/sql-expressions.ts";
const LIST_OPERATORS = {
  name: "drizzle-orm",
  importNames: ["inArray", "notInArray"],
  message: `Import inArray and notInArray from ${LIST_MODULE}. drizzle binds one parameter for each value of a list, D1 takes 100, and only the type there refuses a list of any length.`,
};

export default defineConfig({
  extends: [cloudflare],
  plugins: [
    "eslint",
    "typescript",
    "unicorn",
    "oxc",
    "import",
    "promise",
    "node",
    "react",
    "react-perf",
    "jsx-a11y",
  ],
  categories: {
    correctness: "error",
    suspicious: "error",
    perf: "error",
    pedantic: "error",
  },
  jsPlugins: [
    { name: "threadsift", specifier: "./tools/checks/lint/index.ts" },
    "eslint-plugin-better-tailwindcss",
  ],
  settings: {
    "better-tailwindcss": {
      entryPoint: "web/src/app.css",
      selectors: [
        { kind: "attribute", name: "^className$", match: [{ type: "strings" }] },
        {
          kind: "variable",
          name: String.raw`^\w+(_CLASS|Class)$`,
          match: [{ type: "strings" }, { type: "objectValues" }],
        },
        {
          kind: "callee",
          name: "^element$",
          match: [{ type: "objectValues", path: "^class$" }],
        },
      ],
    },
  },
  rules: {
    ...PRESET_RULES,
    "react/react-in-jsx-scope": "off",
    "typescript/ban-ts-comment": [
      "error",
      {
        "ts-expect-error": "allow-with-description",
        "ts-ignore": true,
        "ts-nocheck": true,
        "ts-check": false,
        minimumDescriptionLength: 10,
      },
    ],
    "unicorn/no-abusive-eslint-disable": "error",
    "jsx-a11y/no-redundant-roles": ["error", { ol: ["list"], ul: ["list"] }],
    "jsx-a11y/label-has-associated-control": ["error", { assert: "htmlFor" }],
    "unicorn/prefer-node-protocol": "error",
    "eslint/no-inline-comments": [
      "error",
      { ignorePattern: String.raw`^\s*(?:@vite-ignore|[#@]__(?:PURE|NO_SIDE_EFFECTS)__)\s*$` },
    ],

    "typescript/consistent-type-assertions": ["error", { assertionStyle: "never" }],
    "typescript/no-non-null-assertion": "error",
    "typescript/no-explicit-any": "error",
    "typescript/prefer-readonly-parameter-types": "off",
    "eslint/max-lines": "off",
    "eslint/max-lines-per-function": "off",
    "import/max-dependencies": "off",
    "typescript/no-import-type-side-effects": "error",
    "import/extensions": ["error", "always", { ignorePackages: true }],
    "import/no-unassigned-import": ["error", { allow: ["**/*.css", "**/zod-jitless.ts"] }],
  },
  overrides: [
    ...PRESET_OVERRIDES,
    {
      files: ["web/src/**"],
      rules: {
        "unicorn/prefer-query-selector": ["error", { allowWithVariables: true }],
        "react-perf/jsx-no-new-object-as-prop": ["error", { nativeAllowList: ["style"] }],
        "react-perf/jsx-no-new-function-as-prop": ["error", { nativeAllowList: ["onClick"] }],
      },
    },
    {
      files: ["web/src/**", "extension/**"],
      rules: {
        "better-tailwindcss/no-unknown-classes": "error",
        "better-tailwindcss/no-conflicting-classes": "error",
      },
    },
    { files: ["*.config.ts", "tools/**"], env: { node: true } },
    {
      files: ["test/**", "test-worker/**", "smoke/**"],
      rules: {
        "typescript/no-floating-promises": "off",
        "vitest/expect-expect": "off",
        "vitest/no-conditional-in-test": "off",
        "vitest/valid-title": "off",
      },
    },
    {
      files: ["test/**", "test-worker/**", "smoke/**", "tools/**"],
      rules: { "eslint/no-await-in-loop": "off" },
    },
    {
      files: ["src/**", "tools/**"],
      rules: { "threadsift/bound-encryption": "error" },
    },
    {
      files: ["src/**"],
      rules: {
        "threadsift/listed-file-deletes": "error",
        "threadsift/no-item-insert": "error",
        "threadsift/state-owner": "error",
        "eslint/no-restricted-imports": ["error", { paths: [LIST_OPERATORS] }],
      },
    },
    {
      files: ["src/features/item/core/item-insert.ts"],
      rules: { "threadsift/no-item-insert": "off" },
    },
    {
      files: BOTH_TARGETS,
      rules: {
        "eslint/no-restricted-globals": ["error", ...NODE_GLOBALS, CORE_FETCH],
        "eslint/no-restricted-imports": [
          "error",
          { patterns: PORT_PATTERNS, paths: [LIST_OPERATORS] },
        ],
      },
    },
    {
      files: [LIST_MODULE],
      rules: { "eslint/no-restricted-imports": ["error", { patterns: PORT_PATTERNS }] },
    },
    {
      files: ["web/**"],
      rules: {
        "eslint/no-restricted-globals": ["error", ...NODE_GLOBALS, WEB_FETCH],
        "eslint/no-restricted-imports": ["error", { patterns: PORT_PATTERNS }],
      },
    },
    {
      files: ["web/src/base/calls.ts"],
      rules: { "eslint/no-restricted-globals": ["error", ...NODE_GLOBALS] },
    },
  ],
  ignorePatterns: [...cloudflare.ignorePatterns, ".claude/**"],
  options: {
    typeAware: true,
    typeCheck: true,
    denyWarnings: true,
    reportUnusedDisableDirectives: "error",
  },
});
