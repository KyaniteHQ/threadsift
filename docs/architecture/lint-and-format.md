# Lint and format

oxlint lints the code and reports TypeScript errors, and oxfmt formats it. Both run directly and not through Vite+, which advises against a separate oxlint configuration and oxfmt configuration ([viteplus.dev lint guide](https://viteplus.dev/guide/lint)). Direct use keeps every oxlint flag and lets oxlint update on its own schedule.

## Reasons the configuration does not show

- The formatter skips Markdown, because oxfmt pads every table column to its widest cell, so a one-cell change would rewrite the whole table. So `pnpm exec oxfmt --check <doc>` checks no file and exits 2 when the doc is the only target.
- Plugin folders. `anti-slop` is vendored from dmmulroy/anti-slop, and the lint, the formatter and the root TypeScript configuration leave it out, so the repository's strict options do not apply to upstream code. The `threadsift` plugin folder is exempt from `typescript/prefer-readonly-parameter-types`, because ESTree nodes are mutable by construction and no `allow` entry exempts the node types. `tools/layout-shift` is exempt too, because its files drive a browser and take a Playwright `Page` as a parameter, as the smoke does.
- Drizzle types are exempt from `prefer-readonly-parameter-types`, because their members are mutable by construction. The rule offers no form that matches the named type alone: `p: SQL & { extra: string[] }` passes, while `p: { extra: string[] }` fails, so a reviewer reads a parameter typed as such an intersection by hand.
- `ol` and `ul` may carry `role="list"`. VoiceOver in Safari drops list semantics from a list with `list-style: none` unless the element carries the role.
- `import/max-dependencies` counts value imports only, because `import type` is erased and adds no runtime or bundle coupling. Counting type imports made code reach a type through `ComponentProps<typeof X>` or `Parameters<typeof f>[0]`, keep a re-export, or copy a helper to stay under the cap. `typescript/no-import-type-side-effects` refuses `import { type X }` with no value beside it, which `verbatimModuleSyntax` keeps as an import of the module and the cap would not count. A route module imports the contract schemas, the core functions and the shared HTTP helpers of its routes, and the route list imports each top-level register function, so their imports grow with the route list.
- Anti-slop leaves out four upstream rules. `no-chained-type-assertions` and `no-widen-then-assert` are not needed, because `typescript/consistent-type-assertions` set to `never` bans the assertion itself. `require-safety-comment-for-type-assertion` conflicts with the comment policy, and `require-readable-spacing` is left out as well.

## Import boundaries

`eslint/no-restricted-imports` does not visit an `import()` type (`type T = import("x")`, `typeof import("x")`), so `threadsift/no-restricted-import-types` refuses that form with the same message. `typescript/consistent-type-imports` is not used, because its `disallowTypeAnnotations` option bans every `import()` type and carries no message for each pattern ([the rule's docs](https://oxc.rs/docs/guide/usage/linter/rules/typescript/consistent-type-imports.html)). `import x = require("x")` is refused by TypeScript's `erasableSyntaxOnly` (TS1294).

The ban on `fetch` outside the web app's call module does not see a destructured `fetch`, and it does not reach the Extension or `smoke/`, which sit outside `web/`.

### `threadsift/layer-imports`

- In `src/core`, `src/features` and `src/http`, `threadsift/static-import-source` refuses every `import()` whose source is not a plain string. Elsewhere, a computed source that holds no string naming a layer path, such as `import(pathToFileURL(path).href)` in the container's fetcher module loader, is not seen.
- `new URL(..., import.meta.url)` and `import.meta.resolve` load nothing and are not checked.

## Custom rules

### `threadsift/no-item-insert`

The rule keeps `itemInsert` the one door for an insert into `items`, so no Item insert skips the Daily budget of its agent token, and none runs while a Restore holds the library ([Export, backup and restore](export-backup-and-restore.md), While it runs). It does not see an alias (`const table = items`), nor the registry insert of the Restore (`insertRows`, which takes its table from `spec.table` and writes the Restore's own rows).

### `threadsift/no-server-value-import`

A plugin rule sees only the file it lints, so the walk reads the other files itself and scans their import statements with regular expressions. The plugin docs ([Writing JS plugins](https://oxc.rs/docs/guide/usage/linter/js-plugins)) do not mention reading files, and the `@oxlint/plugins` types give a rule `context.cwd` and `context.filename`.

The rule sees no `require`, no path alias outside the Extension's WXT aliases and no import in a file that the walk cannot scan as TypeScript. The WXT and Vite configurations run in Node, so the rule's folders exclude them.

### `threadsift/no-await-before-rethrow`

It reports an `await` that runs before a `catch` block throws the caught error, because a failure there replaces the error the caller needs.

- The functions that the `cannotThrow` option lists must catch and log their own failure. Nothing checks that.
- The rule does not see: a nested `catch` that throws, a rethrow of a wrapped error or of any expression other than the caught name, a rethrow inside a helper that the `catch` calls, a `catch` with no parameter or a destructured one, a promise handled with `.then`, and the real exits of a `break` (it treats `break` as the end of the path).

## Whole-repository checks

Lint sees one file at a time, so `pnpm run check:core-layout` and `pnpm run check:doc-refs` read across files. The import scan of `check:core-layout` is a regular expression, like the one of `threadsift/no-server-value-import`, so it shares that rule's blind spots.

## Fixes that run without review

The commit hook and Claude Code's edit hook apply safe fixes only. Suggestion fixes run only through `pnpm lint:fix`, whose diff the agent reads. An edit made through a shell command is not linted, and Codex runs no lint hook, so such an edit meets the lint at the commit hook.

## Outside the lint

`design/prototype/` is reference code, and the CSS of the design system keeps its one-line rule layout, so both stay out of oxlint and oxfmt.
