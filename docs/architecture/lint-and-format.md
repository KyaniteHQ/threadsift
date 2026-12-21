# Lint and format

oxlint lints the code and reports TypeScript errors, and oxfmt formats it. Both run directly and not through Vite+, which advises against a separate oxlint configuration and oxfmt configuration ([viteplus.dev lint guide](https://viteplus.dev/guide/lint)). Direct use keeps every oxlint flag and lets oxlint update on its own schedule.

## Reasons the configuration does not show

- The formatter skips Markdown, because oxfmt pads every table column to its widest cell, so a one-cell change would rewrite the whole table. So `pnpm exec oxfmt --check <doc>` checks no file and exits 2 when the doc is the only target.
- The configuration extends `@cloudflare/oxlint-config`, the shared preset, which builds on `@nkzw/oxlint-config` and brings the rules of its `quality` plugin. The preset's overrides turn off correctness rules in TypeScript files, on the ground that the compiler catches them; type-safety rules such as `no-explicit-any`, `no-non-null-assertion` and `unbound-method` in `*.test.ts` files; and the five `no-unsafe-*` rules in JavaScript files. It also gives five rules looser options. `PRESET_RULES` and `PRESET_OVERRIDES` turn these back on. A rule that a later preset version turns off reports nothing, so a preset update compares `oxlint --print-config` before and after it and turns back on each rule it removed or loosened. Two style rules change across the repository. `curly` takes `multi-line`: a body on the same line as its condition needs no braces, and a body on the next line does. The preset's `all` braces every one-line body; measured in December 2026 by turning the six rules on with `curly` set to `all` and running `oxlint --fix` twice and `oxfmt` once, 17 modules then went over `max-lines` and 41 functions over `max-lines-per-function`, against 2 modules and 1 function with `multi-line`. `unicorn/catch-error-name` also accepts `cause`, the one name `threadsift/no-unknown-parameters` allows for an `unknown` parameter, so the catch clauses and promise handlers that pass `cause` on keep that name.
- In the web app, a variable ID can contain characters that need escaping in a selector. `allowWithVariables` keeps the fixer from turning a direct lookup into an unescaped selector. A native element has no React memo boundary, so its `style` and `onClick` props need no stable identity. The same props on a component still do.
- `quality/no-unsafe-dictionary-type` does not report an empty interface whose name a class expression in the same module also uses (`export const Model = class Entry {}` beside `interface Entry {}`), because it treats the class expression's name as bound in the module. The code has no such pair.
- `@nkzw/no-instanceof` is off, because TypeScript narrows a type with `instanceof`. `no-console` is off for the failure log, the setup-code print, the Extension's log, the tools and the fixture that captures `console.warn`, which write to the console on purpose. `import/no-namespace` is off for `SCHEMA_TABLES`, which finds every table by iterating the exports of the schema module.
- `threadsift/no-runtime-typeof`, `threadsift/no-unknown-parameters` and `threadsift/no-shape-in-symbol-names` come from anti-slop, because the preset does not carry them; the plugin folder's `NOTICE` names the source and its licence. No rule refuses module mocking, because the tests run on `node --test`, whose `mock.module` no rule matches, and [Testing](../testing.md) bans mocks.
- An oracle test file in `oracles/` opens with one `oxlint-disable` for `eslint/max-lines` and `typescript/prefer-readonly-parameter-types`, so the rest of the lint still runs on it. One file holds the model or grammar, the driver and the laws, and its parameters are the test Instance and the framework's `Observation`. `threadsift/no-comments` holds in `oracles/` as everywhere else. The directive sits in the file and not in `oxlint.config.ts`, which has no room under its own 300-line limit for another override. `tsconfig.json` includes `oracles/`, so the type check of the lint reads it.
- The `threadsift` plugin folder is exempt from `typescript/prefer-readonly-parameter-types`, because ESTree nodes are mutable by construction and no `allow` entry exempts the node types. `tools/layout-shift` is exempt too, because its files drive a browser and take a Playwright `Page` as a parameter, as the smoke does.
- Drizzle types are exempt from `prefer-readonly-parameter-types`, because their members are mutable by construction. The rule offers no form that matches the named type alone. `p: SQL & { extra: string[] }` passes, while `p: { extra: string[] }` fails, so a reviewer reads a parameter typed as such an intersection by hand.
- `DigestId` is on the `allow` list of `prefer-readonly-parameter-types`. The rule passes a branded number as a parameter and reports the same type as mutable when it is a member of an object type.
- `ol` and `ul` may carry `role="list"`. VoiceOver in Safari drops list semantics from a list with `list-style: none` unless the element carries the role.
- `import/max-dependencies` counts value imports only, because `import type` is erased and adds no runtime or bundle coupling. Counting type imports made code reach a type through `ComponentProps<typeof X>` or `Parameters<typeof f>[0]`, keep a re-export, or copy a helper to stay under the cap. `typescript/no-import-type-side-effects` refuses `import { type X }` with no value beside it, which `verbatimModuleSyntax` keeps as an import of the module and the cap would not count. A route module imports the contract schemas, the core functions and the shared HTTP helpers of its routes, and the route list imports each top-level register function, so their imports grow with the route list.

## Import boundaries

`typescript/consistent-type-imports`, which the preset turns on, refuses every `import()` type (`type T = import("x")`, `typeof import("x")`) with one message for all of them ([the rule's docs](https://oxc.rs/docs/guide/usage/linter/rules/typescript/consistent-type-imports.html)). `eslint/no-restricted-imports` does not visit that form, so `threadsift/no-restricted-import-types` refuses it as well, with the message of the boundary it crosses. `import x = require("x")` is refused by TypeScript's `erasableSyntaxOnly` (TS1294).

The ban on `fetch` outside the web app's call module does not see a destructured `fetch`, and it does not reach the Extension or `smoke/`, which sit outside `web/`.

### `threadsift/layer-imports`

- In `src/core`, `src/features` and `src/http`, `threadsift/static-import-source` refuses every `import()` whose source is not a plain string. Elsewhere, a computed source that holds no string naming a layer path, such as `import(pathToFileURL(path).href)` in the container's fetcher module loader, is not seen.
- `new URL(..., import.meta.url)` and `import.meta.resolve` load nothing and are not checked.

## Custom rules

### `threadsift/state-owner`

A direct update can skip the transition guard even when the caller can legally import the table. Declare tables with a single writer in `stateOwners` in `tools/core-layout.json`. The layout check requires a kernel declaration, the same export in the shared schema and a feature core owner. The protected tables are `proposals`, `mergeRuns` and `xChecks`. The Job table has several writers. Review its individual transitions, including every call that closes a Job.

The rule checks direct insert, update and delete calls under `src` using a table imported from its declaration or the shared schema. It follows named imports, namespace members and simple constant aliases. It treats a matching method call on a protected table as a write even on a collection. It can miss type assertions, mutable or destructured aliases, tables passed through containers, arbitrary re-exports, dynamic arguments, generic Restore writes and raw SQL. Trace these in [the independent review](../agents/state-machines.md#before-delivery).

### `threadsift/no-item-insert`

The rule keeps `itemInsert` the only function that inserts into `items`, so no Item insert skips the Daily budget of its agent token, and none runs while a Restore holds the library ([Export, backup and restore](export-backup-and-restore.md), While it runs). It does not see an alias (`const table = items`), nor the registry insert of the Restore (`insertRows`, which takes its table from `spec.table` and writes the Restore's own rows).

### `threadsift/no-server-value-import`

A plugin rule sees only the file it lints, so the walk reads the other files itself and scans their import statements with regular expressions. The plugin docs ([Writing JS plugins](https://oxc.rs/docs/guide/usage/linter/js-plugins)) do not mention reading files, and the `@oxlint/plugins` types give a rule `context.cwd` and `context.filename`.

The rule sees no `require`, no path alias outside the Extension's WXT aliases and no import in a file that the walk cannot scan as TypeScript. The WXT and Vite configurations run in Node, so the rule's folders exclude them.

### `threadsift/no-await-before-rethrow`

It reports an `await` that runs before a `catch` block throws the caught error, because a failure there replaces the error the caller needs.

- The functions that the `cannotThrow` option lists must catch and log their own failure. Nothing checks that.
- The rule does not see: a nested `catch` that throws, a rethrow of a wrapped error or of any expression other than the caught name, a rethrow inside a helper that the `catch` calls, a `catch` with no parameter or a destructured one, a promise handled with `.then`, and the real exits of a `break` (it treats `break` as the end of the path).

## Whole-repository checks

Lint sees one file at a time, so `pnpm run check:core-layout` and `pnpm run check:doc-refs` read across files. Oxlint reads only JavaScript and TypeScript, so `pnpm run check:comments` applies the kept kinds of `threadsift/no-comments` to the other tracked source files, outside the folders the lint ignores. It finds a comment with a regular expression for each language, so a comment marker inside a string that spans lines can hide a comment or report a false one. The import scan of `check:core-layout` is a regular expression, like the one of `threadsift/no-server-value-import`, so it shares that rule's blind spots.

## Fixes that run without review

The commit hook and Claude Code's edit hook apply safe fixes only. Suggestion fixes run only through `pnpm lint:fix`, whose diff the agent reads. An edit made through a shell command is not linted, and Codex runs no lint hook, so such an edit meets the lint at the commit hook.

## The extension's types

The extension's tsconfig extends a file that `wxt prepare` writes into `.wxt` (the extension's postinstall, and `pnpm run check:extension`), and its `allowImportingTsExtensions` is valid only with the `noEmit` that file sets. On 2026-12-20 with oxlint 1.98.0, `oxlint --fix` on the extension's `lib` files deleted the three `typescript/prefer-readonly-parameter-types` suppressions there when the generated tsconfig was missing, empty, truncated or `{}`: oxlint rejected the project, lost the type of `Browser.runtime.Port` and reported the suppressions as unused. Removing any one other key of the generated file deleted nothing, and neither did a `.wxt` that held only the tsconfig.

The oxlint config therefore calls `requireExtensionTypes`, which throws unless that tsconfig parses and sets `noEmit`. Every oxlint run (`pnpm lint`, `pnpm lint:fix`, both hooks) then stops before it lints or fixes, and the message names the command that writes the file.

## Outside the lint

`design/prototype/` is reference code, and the CSS of the design system keeps its one-line rule layout, so both stay out of oxlint and oxfmt.
