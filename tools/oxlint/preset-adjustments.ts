import type { DummyRuleMap, OxlintOverride } from "oxlint";

const CORRECTNESS_THE_PRESET_TURNS_OFF_IN_TYPESCRIPT = [
  "constructor-super",
  "getter-return",
  "no-class-assign",
  "no-const-assign",
  "no-dupe-class-members",
  "no-dupe-keys",
  "no-func-assign",
  "no-import-assign",
  "no-new-native-nonconstructor",
  "no-obj-calls",
  "no-redeclare",
  "no-setter-return",
  "no-this-before-super",
  "no-throw-literal",
  "no-unreachable",
  "no-unsafe-negation",
  "no-with",
].map((rule) => `eslint/${rule}`);

const TYPE_SAFETY_THE_PRESET_TURNS_OFF_IN_TESTS_AND_JAVASCRIPT = [
  "no-explicit-any",
  "no-non-null-assertion",
  "no-unsafe-argument",
  "no-unsafe-assignment",
  "no-unsafe-call",
  "no-unsafe-member-access",
  "no-unsafe-return",
  "only-throw-error",
  "unbound-method",
].map((rule) => `typescript/${rule}`);

export const PRESET_RULES: DummyRuleMap = {
  "@nkzw/no-instanceof": "off",
  "eslint/no-unused-vars": "error",
  "eslint/no-warning-comments": "error",
  "typescript/await-thenable": "error",
  "typescript/return-await": "error",
  "typescript/switch-exhaustiveness-check": "error",
  "eslint/curly": "off",
  "typescript/array-type": "off",
  "import/consistent-type-specifier-style": "off",
  "unicorn/numeric-separators-style": "off",
  "unicorn/catch-error-name": "off",
  "unicorn/prefer-string-raw": "off",
};

const PRESET_RESTORES: DummyRuleMap = Object.fromEntries(
  [
    ...CORRECTNESS_THE_PRESET_TURNS_OFF_IN_TYPESCRIPT,
    ...TYPE_SAFETY_THE_PRESET_TURNS_OFF_IN_TESTS_AND_JAVASCRIPT,
  ].map((rule) => [rule, "error"]),
);

const LOG_OUTPUT_FILES = [
  "src/core/kernel/failure-log.ts",
  "src/targets/node/setup-code.ts",
  "extension/lib/log.ts",
  "test/one-hop-fixtures.ts",
  "tools/**",
];

export const PRESET_OVERRIDES: OxlintOverride[] = [
  { files: ["**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"], rules: PRESET_RESTORES },
  { files: LOG_OUTPUT_FILES, rules: { "eslint/no-console": "off" } },
  {
    files: ["src/features/restore/core/restore-registry.ts"],
    rules: { "import/no-namespace": "off" },
  },
];
