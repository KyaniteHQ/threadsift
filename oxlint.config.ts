import { existsSync, readFileSync, readdirSync } from "node:fs";

import cloudflare from "@cloudflare/oxlint-config";
import { defineConfig } from "oxlint";
import type { DummyRuleMap } from "oxlint";

import { SOURCES } from "./src/core/contract/item-contract.ts";
import { PRESET_OVERRIDES, PRESET_RULES } from "./tools/oxlint/preset-adjustments.ts";
import { requireTsconfigs } from "./tools/oxlint/require-tsconfigs.ts";
requireTsconfigs();

const NODE_GLOBALS = ["process", "Buffer", "global", "__dirname", "__filename", "require"].map(
  (name) => ({
    name,
    message:
      "Node globals do not exist on the Worker or in the browser; src/core/, src/features/, src/http/ and web/ run there (docs/architecture/one-codebase-two-install-targets.md).",
  }),
);

const CANNOT_THROW = {
  "src/core/kernel/failure-log.ts": ["bestEffort", "logFailure", "readOrAssume", "reportFailure"],
};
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
const DATABASE_DRIVERS = readdirSync(new URL("node_modules/drizzle-orm/", import.meta.url)).filter(
  (folder) => existsSync(new URL(`node_modules/drizzle-orm/${folder}/driver.js`, import.meta.url)),
);
const DATABASE_DRIVER_PATTERN = {
  regex: `^drizzle-orm/(${DATABASE_DRIVERS.join("|")})(/|$)`,
  message:
    "The core gets its database through the Database port; the target opens it with a driver of Drizzle under src/targets/.",
};
const GLOBAL_OBJECTS = ["globalThis", "window", "self"];
const CORE_FETCH = {
  name: "fetch",
  message:
    "The core sends requests through the network port (ports.network) or ports.ai.request, which hold the rules for hosts and redirects.",
};
const PLATFORMS = ["cloudflare", "worker", "d1", "r2", "container", "node"];
const WORKER_ENTRY = /entrypoint: "(?<path>[^"]+)"/u.exec(
  readFileSync(new URL("cloudflare.config.ts", import.meta.url), "utf8"),
)?.groups?.["path"];

if (WORKER_ENTRY === undefined) {
  throw new Error("cloudflare.config.ts names no entrypoint, so its imports go unchecked");
}

const VAULT_QUEUE_PATTERN = {
  regex: String.raw`(^|/)vault-queue\.ts$`,
  message:
    "A writer declares which Vault notes its change makes stale in STALE (src/core/vault-queue/vault-stale.ts); only the vault modules import vault-queue.ts (docs/architecture/vault-mirror.md, Queue).",
};

const LIST_MODULE = "src/core/kernel/sql-expressions.ts";
const LIST_NAMES = ["inArray", "notInArray"];
const OPERATOR_FACTORY = "getOperators";
const LIST_SOURCES = [
  { name: "drizzle-orm", importNames: [...LIST_NAMES, OPERATOR_FACTORY] },
  { name: "drizzle-orm/relations", importNames: [OPERATOR_FACTORY] },
  ...[
    "sql",
    "sql/expressions",
    "sql/expressions/conditions",
    "sqlite-core/expressions",
    "pg-core/expressions",
    "mysql-core/expressions",
    "singlestore-core/expressions",
    "gel-core/expressions",
  ].map((path) => ({ name: `drizzle-orm/${path}`, importNames: LIST_NAMES })),
];
const LIST_OPERATORS = LIST_SOURCES.map(({ name, importNames }) => ({
  name,
  importNames,
  message: `Import inArray and notInArray from ${LIST_MODULE}, not from drizzle-orm, and not through its getOperators. drizzle binds one parameter for each value of a list, D1 takes 100, and only the type there refuses a list of any length.`,
}));

const ENVIRONMENT_OWNER =
  "Only nodeEnvironment (src/targets/node/environment.ts) reads the container's environment, because it takes an empty variable for an unset one.";
const PROCESS_ENVIRONMENT = {
  name: "node:process",
  importNames: ["default", "env"],
  message: ENVIRONMENT_OWNER,
};

interface ImportPattern {
  readonly regex: string;
  readonly message: string;
}

function restrictImports(
  patterns: ReadonlyArray<ImportPattern>,
  paths: typeof LIST_OPERATORS = [...LIST_OPERATORS, PROCESS_ENVIRONMENT],
): DummyRuleMap {
  const options = { patterns: patterns.map((pattern) => ({ ...pattern })) };

  return {
    "eslint/no-restricted-imports": ["error", { ...options, paths }],
    "threadsift/no-restricted-import-types": ["error", options],
  };
}

const BASE64_BASELINE =
  "Uint8Array base64 methods are Baseline newly available (2025-09-05), not widely available, so the web app does not call them.";

const WEB_FETCH = {
  name: "fetch",
  message:
    "The web app calls the server through web/src/base/calls.ts, which gives every read its deadline and makes every write name one (docs/architecture/web-app.md, Read and write deadlines).",
};

const REACT_CLASSES =
  "React writes the class of every element it draws, so a class added by hand disappears at the next render. Put it in className.";
const REACT_TRANSITIONS =
  "React decides when a state change reaches the page, so a view transition started by hand can show the old screen. Use ViewTransition from react.";

const STORAGE_DOORS = ["web/src/base/storage-change.ts", "web/src/data/entered-library.ts"];

const SKIPS = ["skip", "skipIf", "runIf", "todo", "fixme"].map((property) => ({
  property,
  message:
    "A skipped test proves nothing and the run still passes. Assert what the test needs from the machine, so that it fails where it cannot run.",
}));

const SILENT_SELECT = {
  property: "selectOption",
  message:
    "The browser sees no input here, so it counts the shift that the choice causes as unexpected. Use select from tools/layout-shift/presses.ts, which presses keys.",
};
const SILENT_FILL = {
  property: "fill",
  message:
    "The browser sees no input here, so it counts the shift that the text causes as unexpected. Use fill from tools/layout-shift/presses.ts, which presses keys.",
};
const SILENT_EVENTS = ["clear", "dispatchEvent"].map((property) => ({
  property,
  message:
    "The browser sees no input here, so it counts the shift that the change causes as unexpected. Press the keys or the button with tools/layout-shift/presses.ts.",
}));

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
    "threadsift/layer-imports": "error",
    "threadsift/regex-letters": "error",
    "threadsift/no-overlapping-interval": "error",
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
        "threadsift/age-has-a-floor": "error",
        "threadsift/browser-storage": ["error", STORAGE_DOORS],
        "threadsift/error-boundary-recovers": "error",
        "threadsift/in-page-link": "error",
        "threadsift/input-typing-help": "error",
        "threadsift/interval-pauses-hidden": "error",
        "threadsift/leaving-expires": "error",
        "threadsift/locked-while-sending": "error",
        "threadsift/modal-aware-keys": "error",
        "threadsift/module-suspense": "error",
        "threadsift/no-clock-in-render": "error",
        "threadsift/no-effect-fan-out": "error",
        "threadsift/no-exact-scroll": "error",
        "threadsift/no-lagging-state-ref": "error",
        "threadsift/no-text-key": "error",
        "threadsift/one-path-reader": "error",
        "threadsift/paired-layout-cleanup": "error",
        "threadsift/traversal-marks-itself": "error",
      },
    },
    {
      files: ["web/src/**", "extension/entrypoints/**", "extension/lib/**"],
      rules: {
        "threadsift/blocked-says-why": "error",
        "threadsift/code-in-pre": "error",
        "threadsift/counted-text": "error",
        "threadsift/focus-after-await": "error",
        "threadsift/focus-place": "error",
        "threadsift/id-reference": "error",
        "threadsift/interface-text": "error",
        "threadsift/key-handler": "error",
        "threadsift/list-markup": "error",
        "threadsift/live-region": "error",
        "threadsift/native-refusal": "error",
        "threadsift/no-hover-title": "error",
        "threadsift/no-text-comparison": "error",
      },
    },
    {
      files: ["web/src/reader/StoredPicture.tsx"],
      rules: { "threadsift/no-hover-title": ["error", { allowedOn: ["img"] }] },
    },
    {
      files: ["web/src/**"],
      rules: {
        "threadsift/busy-button": "error",
        "threadsift/checked-ready": "error",
        "threadsift/cleared-result": "error",
        "threadsift/followed-storage": "error",
        "threadsift/frozen-outside-value": "error",
        "threadsift/gone-subject": "error",
        "threadsift/hidden-error": "error",
        "threadsift/kept-answer": "error",
        "threadsift/late-answer": "error",
        "threadsift/late-navigation": "error",
        "threadsift/named-field": "error",
        "threadsift/pure-updater": "error",
        "threadsift/settled-question": "error",
        "threadsift/single-flight": "error",
        "threadsift/ticketed-state": "error",
        "threadsift/told-storage": "error",
        "threadsift/whole-answer": "error",
        "threadsift/write-then-await": "error",
      },
    },
    {
      files: ["web/src/**", "extension/entrypoints/**", "extension/lib/**"],
      rules: {
        "threadsift/fetch-deadline": "error",
        "threadsift/kept-import": "error",
      },
    },
    {
      files: ["src/**", "web/src/**", "extension/**"],
      rules: { "threadsift/one-pass-fill": "error" },
    },
    {
      files: ["web/src/paste/PasteCard.tsx", "web/src/reader/Tags.tsx"],
      rules: { "jsx-a11y/prefer-tag-over-role": "off" },
    },
    { files: ["*.config.ts", "tools/**"], env: { node: true } },
    {
      files: ["src/**", "web/**", "extension/**", "tools/**"],
      rules: { "threadsift/literal-replacement": "error" },
    },
    {
      files: ["src/**", "tools/**"],
      rules: {
        "threadsift/abort-checked": "error",
        "threadsift/bound-encryption": "error",
        "threadsift/bounded-waits": "error",
        "threadsift/caught-error-read": "error",
        "threadsift/loop-over-pages": "error",
        "threadsift/safe-listeners": "error",
        "threadsift/whole-stream": "error",
      },
    },
    {
      files: ["src/**"],
      rules: {
        "threadsift/answer-headers": "error",
        "threadsift/scan-in-loop": "error",
        "threadsift/cache-headers": "error",
        "threadsift/stoppable-waits": "error",
        "threadsift/kept-promise": "error",
        "threadsift/outside-text": "error",
      },
    },
    {
      files: ["extension/**"],
      rules: { "threadsift/caught-error-read": "error" },
    },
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
      files: ["test/**", "test-worker/**", "smoke/**"],
      rules: {
        "threadsift/test-cleanup": "error",
        "threadsift/test-clock": "error",
        "threadsift/test-proof": "error",
        "threadsift/test-wait": "error",
        "eslint/no-restricted-properties": [
          "error",
          ...SKIPS,
          {
            object: "process",
            property: "platform",
            message:
              "A test that runs another way on another system proves less there. Assert what it needs from the machine, so that it fails where it cannot run.",
          },
        ],
      },
    },
    {
      files: ["smoke/**"],
      rules: {
        "threadsift/playwright-locator": "error",
        "threadsift/playwright-measure": "error",
        "threadsift/playwright-step-order": "error",
      },
    },
    {
      files: ["tools/**"],
      rules: { "threadsift/playwright-locator": ["error", { listsOnly: true }] },
    },
    {
      files: ["test/**", "test-worker/**", "smoke/**", "tools/**"],
      rules: { "eslint/no-await-in-loop": "off" },
    },
    {
      files: ["src/**", "web/src/**", "extension/**", "tools/**", "smoke/**"],
      rules: { "threadsift/canonical-number": "error" },
    },
    {
      files: ["tools/**"],
      rules: {
        "threadsift/tool-answer-text": "error",
        "threadsift/tool-cleanup": "error",
        "threadsift/tool-deadlines": "error",
        "threadsift/tool-results": "error",
      },
    },
    {
      files: ["tools/layout-shift/**"],
      rules: { "eslint/no-restricted-properties": ["error", SILENT_SELECT, ...SILENT_EVENTS] },
    },
    {
      files: ["tools/layout-shift/**"],
      excludeFiles: ["tools/layout-shift/presses.ts"],
      rules: {
        "eslint/no-restricted-properties": ["error", SILENT_SELECT, SILENT_FILL, ...SILENT_EVENTS],
      },
    },
    {
      files: ["test/**", "smoke/**", "tools/**"],
      rules: { "threadsift/loopback-server": "error" },
    },
    {
      files: ["src/**"],
      excludeFiles: ["src/features/item/core/item-insert.ts"],
      rules: { "threadsift/no-item-insert": "error" },
    },
    {
      files: ["src/**"],
      rules: {
        "threadsift/listed-file-deletes": "error",
        "threadsift/elapsed-clock": "error",
        "threadsift/no-module-state": "error",
        "threadsift/one-sided-age": "error",
        "threadsift/no-route-pattern": "error",
        "threadsift/no-sql-exclusion-list": "error",
        "threadsift/retry-after-reader": "error",
        "threadsift/rounded-sql-cast": "error",
        "threadsift/service-limit": ["error", { services: [...SOURCES], platforms: PLATFORMS }],
        "threadsift/state-owner": "error",
        "threadsift/stop-is-final": "error",
      },
    },
    {
      files: ["src/**", "tools/**", "smoke/**"],
      rules: { "threadsift/finish-reason": "error" },
    },
    {
      files: ["src/**", "tools/**"],
      rules: {
        "threadsift/no-await-before-rethrow": [
          "error",
          { cannotThrow: CANNOT_THROW, finalizers: true, helpers: true },
        ],
      },
    },
    {
      files: ["src/**"],
      excludeFiles: ["src/targets/node/environment.ts"],
      rules: {
        "node/no-process-env": "error",
        "eslint/no-restricted-properties": [
          "error",
          { object: "process", property: "env", message: ENVIRONMENT_OWNER },
        ],
      },
    },
    {
      files: [WORKER_ENTRY],
      rules: { "threadsift/lazy-entry": "error" },
    },
    {
      files: ["web/src/**", "extension/entrypoints/**", "extension/lib/**"],
      rules: {
        "threadsift/no-server-value-import": ["error", { forbidden: SERVER_MODULES }],
        "threadsift/bounded-storage": "error",
        "threadsift/list-role": "error",
        "threadsift/whole-pixel-scroll": "error",
      },
    },
    {
      files: ["web/src/**", "extension/entrypoints/**", "extension/lib/**"],
      rules: { "threadsift/followed-media-query": "error" },
    },
    {
      files: ["extension/entrypoints/**", "extension/lib/**"],
      rules: {
        "threadsift/extension-waits": "error",
        "threadsift/picked-answer-fields": "error",
        "threadsift/stable-page-parts": "error",
      },
    },
    {
      files: ["extension/entrypoints/**"],
      rules: { "threadsift/page-state-answers": "error" },
    },
    {
      files: ["src/**"],
      rules: restrictImports([]),
    },
    {
      files: ["src/core/**", "src/features/**", "src/http/**"],
      rules: {
        "threadsift/static-import-source": "error",
        ...restrictImports([...PORT_PATTERNS, DATABASE_DRIVER_PATTERN, VAULT_QUEUE_PATTERN]),
      },
    },
    {
      files: ["src/core/**", "src/features/*/core/**"],
      rules: restrictImports([
        ...PORT_PATTERNS,
        HONO_PATTERN,
        DATABASE_DRIVER_PATTERN,
        VAULT_QUEUE_PATTERN,
      ]),
    },
    {
      files: ["src/core/*/vault-*.ts", "src/features/*/core/vault-*.ts"],
      rules: restrictImports([...PORT_PATTERNS, HONO_PATTERN, DATABASE_DRIVER_PATTERN]),
    },
    {
      files: ["src/core/**", "src/features/**", "src/http/**", "web/**"],
      rules: { "eslint/no-restricted-globals": ["error", ...NODE_GLOBALS] },
    },
    {
      files: ["src/core/**", "src/features/**", "src/http/**"],
      rules: {
        "eslint/no-restricted-globals": ["error", ...NODE_GLOBALS, CORE_FETCH],
        "eslint/no-restricted-properties": [
          "error",
          ...GLOBAL_OBJECTS.map((object) => ({
            object,
            property: CORE_FETCH.name,
            message: CORE_FETCH.message,
          })),
        ],
      },
    },
    {
      files: ["web/**"],
      excludeFiles: ["web/src/base/calls.ts"],
      rules: {
        "eslint/no-restricted-globals": ["error", ...NODE_GLOBALS, WEB_FETCH],
        "eslint/no-restricted-properties": [
          "error",
          ...GLOBAL_OBJECTS.map((object) => ({
            object,
            property: WEB_FETCH.name,
            message: WEB_FETCH.message,
          })),
          { property: "toBase64", message: BASE64_BASELINE },
          { object: "Uint8Array", property: "fromBase64", message: BASE64_BASELINE },
          { property: "classList", message: REACT_CLASSES },
          { object: "document", property: "startViewTransition", message: REACT_TRANSITIONS },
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
    {
      files: [LIST_MODULE],
      rules: restrictImports(
        [...PORT_PATTERNS, HONO_PATTERN, DATABASE_DRIVER_PATTERN, VAULT_QUEUE_PATTERN],
        [],
      ),
    },
  ],
  ignorePatterns: [...cloudflare.ignorePatterns, ".claude/**", ".agents/skills/impeccable/**"],
  options: {
    typeAware: true,
    typeCheck: true,
    denyWarnings: true,
    reportUnusedDisableDirectives: "error",
  },
});
