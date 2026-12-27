import { join } from "node:path";

import type { Rule } from "@oxlint/plugins";
import { RuleTester } from "oxlint/plugins-dev";
import { it } from "vitest";

import { columnDefaultRule } from "../tools/oxlint/threadsift/rules/column-default.ts";
import { independentStepsRule } from "../tools/oxlint/threadsift/rules/independent-steps.ts";
import { lazyEntryRule } from "../tools/oxlint/threadsift/rules/lazy-entry.ts";
import { namedSizeLimitRule } from "../tools/oxlint/threadsift/rules/named-size-limit.ts";
import { noGrowingCopyRule } from "../tools/oxlint/threadsift/rules/no-growing-copy.ts";
import { noRoutePatternRule } from "../tools/oxlint/threadsift/rules/no-route-pattern.ts";
import { noSqlExclusionListRule } from "../tools/oxlint/threadsift/rules/no-sql-exclusion-list.ts";
import { numberTextReaderRule } from "../tools/oxlint/threadsift/rules/number-text-reader.ts";
import { pageCursorReadRule } from "../tools/oxlint/threadsift/rules/page-cursor-read.ts";
import { retryAfterReaderRule } from "../tools/oxlint/threadsift/rules/retry-after-reader.ts";
import { roundedSqlCastRule } from "../tools/oxlint/threadsift/rules/rounded-sql-cast.ts";
import { serviceLimitRule } from "../tools/oxlint/threadsift/rules/service-limit.ts";
import { REPOSITORY_ROOT } from "../tools/oxlint/threadsift/shared/bindings.ts";

RuleTester.describe = (_name, run) => {
  run();
};
RuleTester.it = (name, run) => {
  it(name, run);
};

const IN_JOBS = { filename: join(REPOSITORY_ROOT, "src/core/jobs/job-rows.ts") };

const tester = new RuleTester({
  languageOptions: { sourceType: "module", parserOptions: { lang: "ts" } },
});

function refuses(
  name: string,
  rule: Rule,
  cases: Readonly<{ valid: ReadonlyArray<string>; invalid: ReadonlyArray<string> }>,
  setting: Readonly<{ filename: string; options?: Array<{ services: Array<string> }> }> = IN_JOBS,
): void {
  tester.run(name, rule, {
    valid: cases.valid.map((code) => ({ code, ...setting })),
    invalid: cases.invalid.map((code) => ({ code, ...setting, errors: 1 })),
  });
}

refuses("rounded-sql-cast", roundedSqlCastRule, {
  valid: [
    "sql`cast(round(unixepoch('subsec') * 1000) as integer)`;",
    "sql`cast(${size} as integer) / 2`;",
    "sql`cast(count(*) as integer)`;",
  ],
  invalid: ["sql`cast((words) / 220.5 as integer)`;"],
});

refuses("named-size-limit", namedSizeLimitRule, {
  valid: [
    "z.string().min(1).max(NOTE_MAX);",
    "z.number().max(100);",
    "z.array(z.number()).length(1);",
    "Math.max(240);",
  ],
  invalid: ["z.array(z.string()).max(50);", "z.string().trim().min(8);"],
});

refuses("number-text-reader", numberTextReaderRule, {
  valid: [
    "z.string().transform(Number);",
    "z.string().regex(/^[a-z]+$/u).transform(Number);",
    String.raw`z.string().regex(/^\d+$/u);`,
  ],
  invalid: [String.raw`z.string().regex(/^\d{1,9}$/u).max(LONG).transform(Number);`],
});

refuses("retry-after-reader", retryAfterReaderRule, {
  valid: ['retryAfterMs(headers.get("retry-after"), now);', "Number(limit.reset);"],
  invalid: [
    'Number(answer.headers.get("Retry-After") ?? 0);',
    "Number.parseInt(retryAfter, 10);",
    "Date.parse(answer.retryAfter);",
  ],
});

refuses("page-cursor-read", pageCursorReadRule, {
  valid: [
    "const page = await files.list(prefix, null, 100); go(page.paths, page.cursor);",
    "const { paths, cursor } = await files.list(prefix, at, 100);",
    "const page = await files.list(prefix, at, 100); send(page);",
    "const rows = await store.list(prefix); send(rows.length);",
  ],
  invalid: [
    "const { paths } = await files.list(prefix, null, 1);",
    "const page = await files.list(prefix, null, 100); if (page.paths.length === 0) done();",
  ],
});

refuses("no-growing-copy", noGrowingCopyRule, {
  valid: [
    "function walk(at, seen) { seen.push(at); return walk(next(at), seen); }",
    "function walk(at, seen) { return other(next(at), [...seen, at]); }",
    "function walk(at) { return walk([...rows, at]); }",
  ],
  invalid: [
    "const pages = async (cursor, rows = []) => pages(next, [...rows, await one(cursor)]);",
  ],
});

refuses("no-route-pattern", noRoutePatternRule, {
  valid: [String.raw`const api = /^\/apiary/u;`, 'const path = "/api/items";'],
  invalid: [String.raw`const uploads = /^\/api\/(?:restores|captures)\/\d+$/u;`],
});

refuses("column-default", columnDefaultRule, {
  valid: [
    'text("name").notNull();',
    'text("note").notNull().default("");',
    'text("ids").notNull().default("[]");',
    'text("state", { enum: STATES }).notNull().default("waiting");',
    'integer("tries").notNull().default(0);',
  ],
  invalid: ['text("language").notNull().default("en");', 'text("model").default(sql``);'],
});

refuses("no-sql-exclusion-list", noSqlExclusionListRule, {
  valid: ["sql`state in ('waiting', 'running')`;", "sql`id not in (select id from kept)`;"],
  invalid: ["sql`${jobs.state} NOT IN ('done', 'failed')`;"],
});

const SERVICES = [{ services: ["github", "x"] }];

refuses(
  "service-limit",
  serviceLimitRule,
  {
    valid: ["if (size > FILE_BYTES) refuse();", "send(GITHUB_FILE_BYTES);"],
    invalid: ["if (X_POSTS_MAX < posts.length) refuse();"],
  },
  { ...IN_JOBS, options: SERVICES },
);

refuses(
  "service-limit",
  serviceLimitRule,
  { valid: ["if (size > GITHUB_FILE_BYTES) refuse();"], invalid: [] },
  { filename: join(REPOSITORY_ROOT, "src/features/github/core/tree.ts"), options: SERVICES },
);

const FROM_THREE =
  'import { a } from "./a.ts"; import { b } from "./b.ts"; import { c } from "./c.ts";';

refuses("independent-steps", independentStepsRule, {
  valid: [
    FROM_THREE + "async function run() { await a(); await b(); }",
    FROM_THREE + "async function run() { const x = await a(); await b(x); await c(x); }",
    'import { a, b, c } from "./a.ts"; async function run() { await a(); await b(); await c(); }',
    FROM_THREE +
      'import { bestEffort } from "./log.ts"; async function run() { await bestEffort(a); await bestEffort(b); await bestEffort(c); }',
  ],
  invalid: [
    FROM_THREE + "async function run(now) { await a(now); const d = 1; await b(d); await c(); }",
  ],
});

refuses("lazy-entry", lazyEntryRule, {
  valid: [
    'import type { Env } from "./ports.ts"; const load = () => import("./handlers.ts");',
    'import { type Env } from "./ports.ts";',
    'export type { Env } from "./ports.ts";',
  ],
  invalid: [
    'import { report } from "./log.ts";',
    'import "./setup.ts";',
    'export { Room } from "./room.ts";',
    'export * from "./room.ts";',
  ],
});
