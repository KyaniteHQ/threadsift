import cloudflare from "@cloudflare/oxlint-config";
import { defineConfig } from "oxlint";
import type { DummyRuleMap } from "oxlint";

import { PRESET_OVERRIDES, PRESET_RULES } from "./tools/oxlint/preset-adjustments.ts";
import { requireExtensionTypes } from "./tools/oxlint/require-extension-types.ts";
requireExtensionTypes();

const NODE_GLOBALS = ["process", "Buffer", "global", "__dirname", "__filename", "require"].map(
  (name) => ({
    name,
    message:
      "Node globals do not exist on the Worker or in the browser; src/core/, src/features/, src/http/ and web/ run there (docs/architecture/one-codebase-two-install-targets.md).",
  }),
);

const CANNOT_THROW = { "src/core/kernel/failure-log.ts": ["bestEffort", "readOrAssume"] };
const SERVER_MODULES = ["^(drizzle-orm|hono)(/|$)", "^@hono/", "^node:", "^cloudflare:"];
const HONO_PATTERN = {
  regex: "^(hono(/|$)|@hono/)",
  message:
    "src/core and the core halves do not import hono or @hono/*; move the code that needs it into the http half of the feature that owns the route, src/features/<feature>/http/, or into src/http/ (docs/architecture/repository-layout.md).",
};
const PORT_PATTERNS = [
  {
    regex: "^(node|cloudflare):",
    message:
      "src/core/, src/features/ and src/http/ run on both targets; a runtime module belongs in an adapter under src/targets/ (docs/architecture/one-codebase-two-install-targets.md).",
  },
  {
    regex: "(^|[/#@])targets(/|$)",
    message:
      "src/core/, src/features/ and src/http/ never import an adapter; the target entry passes ports in through createApp(ports).",
  },
];
const VAULT_QUEUE_PATTERN = {
  regex: String.raw`(^|/)vault-queue\.ts$`,
  message:
    "A writer declares which Vault notes its change makes stale in STALE (src/core/kernel/vault-stale.ts); only the vault modules import vault-queue.ts (docs/architecture/vault-mirror.md, Queue).",
};

interface ImportPattern {
  readonly regex: string;
  readonly message: string;
}

function restrictImports(patterns: ReadonlyArray<ImportPattern>): DummyRuleMap {
  const options = { patterns: patterns.map((pattern) => ({ ...pattern })) };

  return {
    "eslint/no-restricted-imports": ["error", options],
    "threadsift/no-restricted-import-types": ["error", options],
  };
}

const BASE64_BASELINE =
  "Uint8Array base64 methods are Baseline newly available (2025-09-05), not widely available, so the web app does not call them (docs/agents/changing-code.md).";

const WEB_FETCH = {
  name: "fetch",
  message:
    "The web app calls the server through web/src/calls.ts, which gives every read its deadline and makes every write name one (docs/architecture/web-app.md, Read and write deadlines).",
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
  jsPlugins: [{ name: "threadsift", specifier: "./tools/oxlint/threadsift/index.ts" }],
  rules: {
    ...PRESET_RULES,
    "threadsift/no-comments": "error",
    "threadsift/no-runtime-typeof": "error",
    "threadsift/no-shape-in-symbol-names": "error",
    "threadsift/no-unknown-parameters": "error",
    "threadsift/layer-imports": "error",
    "threadsift/no-await-before-rethrow": [
      "error",
      { cannotThrow: CANNOT_THROW, finalizers: false },
    ],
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
    "unicorn/prefer-node-protocol": "error",
    "eslint/no-inline-comments": [
      "error",
      { ignorePattern: String.raw`^\s*(?:@vite-ignore|[#@]__(?:PURE|NO_SIDE_EFFECTS)__)\s*$` },
    ],

    "typescript/consistent-type-assertions": ["error", { assertionStyle: "never" }],
    "typescript/no-non-null-assertion": "error",
    "typescript/no-explicit-any": "error",
    "typescript/prefer-readonly-parameter-types": [
      "error",
      {
        ignoreInferredTypes: true,
        allow: [
          { from: "package", name: "Context", package: "hono" },
          { from: "package", name: "McpServer", package: "@modelcontextprotocol/server" },
          { from: "package", name: "OpenAPIHono", package: "@hono/zod-openapi" },
          { from: "lib", name: "Document" },
          {
            from: "file",
            name: ["Database", "DigestId", "Look", "LogMonth", "InputKind", "Slots", "PaneSplits"],
          },
          { from: "package", name: ["ZodError", "ZodObject", "ZodType"], package: "zod" },
          {
            from: "package",
            name: ["DatabaseSync", "IncomingMessage", "ErrnoException", "ChildProcess"],
            package: "@types/node",
          },
          {
            from: "lib",
            name: [
              "Request",
              "HTMLElement",
              "Element",
              "Node",
              "Text",
              "Range",
              "Selection",
              "DOMRect",
              "KeyboardEvent",
              "PointerEvent",
              "EventTarget",
              "AbortSignal",
              "URL",
              "ReadableStream",
              "Uint8Array",
              "DataView",
              "Response",
              "RequestInit",
              "AsyncIterable",
            ],
          },
          {
            from: "package",
            name: [
              "RefObject",
              "ChangeEvent",
              "SubmitEvent",
              "MouseEvent",
              "KeyboardEvent",
              "ReactNode",
              "SyntheticEvent",
            ],
            package: "@types/react",
          },
          {
            from: "package",
            name: ["SQL", "SQLWrapper", "SQLiteColumn", "SQLiteTable", "Subquery"],
            package: "drizzle-orm",
          },
        ],
      },
    ],
    "import/max-dependencies": ["error", { max: 10, ignoreTypeImports: true }],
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
      files: ["web/src/PasteCard.tsx", "web/src/Tags.tsx"],
      rules: { "jsx-a11y/prefer-tag-over-role": "off" },
    },
    { files: ["*.config.ts", "tools/**"], env: { node: true } },
    {
      files: ["test/**", "smoke/**"],
      rules: {
        "eslint/max-lines-per-function": "off",
        "typescript/no-floating-promises": "off",
        "typescript/prefer-readonly-parameter-types": "off",
      },
    },
    {
      files: ["src/**"],
      excludeFiles: ["src/features/item/core/item-rows.ts"],
      rules: { "threadsift/no-item-insert": "error" },
    },
    {
      files: ["src/**"],
      rules: {
        "threadsift/state-owner": "error",
        "threadsift/no-await-before-rethrow": [
          "error",
          { cannotThrow: CANNOT_THROW, finalizers: true },
        ],
      },
    },
    {
      files: ["web/src/**", "extension/entrypoints/**", "extension/lib/**"],
      rules: { "threadsift/no-server-value-import": ["error", { forbidden: SERVER_MODULES }] },
    },
    {
      files: ["tools/oxlint/threadsift/**", "tools/layout-shift/**"],
      rules: { "typescript/prefer-readonly-parameter-types": "off" },
    },
    {
      files: ["src/http/**", "src/features/*/http/**"],
      rules: { "import/max-dependencies": ["error", { max: 14, ignoreTypeImports: true }] },
    },
    {
      files: ["src/http/routes.ts"],
      rules: { "import/max-dependencies": "off" },
    },
    {
      files: ["src/core/**", "src/features/**", "src/http/**"],
      rules: {
        "threadsift/static-import-source": "error",
        ...restrictImports([...PORT_PATTERNS, VAULT_QUEUE_PATTERN]),
      },
    },
    {
      files: ["src/core/**", "src/features/*/core/**"],
      rules: restrictImports([...PORT_PATTERNS, HONO_PATTERN, VAULT_QUEUE_PATTERN]),
    },
    {
      files: ["src/core/*/vault-*.ts", "src/features/*/core/vault-*.ts"],
      rules: restrictImports([...PORT_PATTERNS, HONO_PATTERN]),
    },
    {
      files: ["src/core/**", "src/features/**", "src/http/**", "web/**"],
      rules: { "eslint/no-restricted-globals": ["error", ...NODE_GLOBALS] },
    },
    {
      files: ["web/**"],
      excludeFiles: ["web/src/calls.ts"],
      rules: {
        "eslint/no-restricted-globals": ["error", ...NODE_GLOBALS, WEB_FETCH],
        "eslint/no-restricted-properties": [
          "error",
          ...["globalThis", "window", "self"].map((object) => ({
            object,
            property: WEB_FETCH.name,
            message: WEB_FETCH.message,
          })),
          { property: "toBase64", message: BASE64_BASELINE },
          { object: "Uint8Array", property: "fromBase64", message: BASE64_BASELINE },
        ],
      },
    },
    {
      files: ["web/**"],
      rules: restrictImports([
        {
          regex: "^(node|cloudflare):",
          message: "web/ runs in the browser, so it imports no runtime module.",
        },
      ]),
    },
  ],
  ignorePatterns: [
    ...cloudflare.ignorePatterns,
    "design/prototype/**",
    ".claude/**",
    ".agents/skills/impeccable/**",
  ],
  options: {
    typeAware: true,
    typeCheck: true,
    denyWarnings: true,
    reportUnusedDisableDirectives: "error",
  },
});
