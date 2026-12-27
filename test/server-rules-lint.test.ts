import { join } from "node:path";

import type { Rule } from "@oxlint/plugins";
import { RuleTester } from "oxlint/plugins-dev";
import { it } from "vitest";

import { columnDefaultRule } from "../tools/oxlint/threadsift/rules/column-default.ts";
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
  setting: Readonly<{
    filename: string;
    options?: Array<{ services: Array<string>; platforms: Array<string> }>;
  }> = IN_JOBS,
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
    "sql`cast(json_extract(row, '$.a/b') as integer)`;",
    "sql`cast(strftime('%Y', at / 1000.0, 'unixepoch') as integer)`;",
  ],
  invalid: [
    "sql`cast((words) / 220.5 as integer)`;",
    "sql`cast((words / 220.5) as integer)`;",
    "sql`cast(coalesce(words * 1.5, 0) as int)`;",
    "const minutes = sql`words / 220.5`; sql`cast(${minutes} as\n integer)`;",
    'raw("CAST(words * 1.5 AS INTEGER)");',
  ],
});

refuses("named-size-limit", namedSizeLimitRule, {
  valid: [
    "z.string().min(1).max(NOTE_MAX);",
    "z.number().max(100);",
    "z.coerce.number().max(100);",
    "z.array(z.number()).length(1);",
    "Math.max(240);",
    "if (parts.length > 2) stop();",
    "if (text.length > NOTE_MAX) stop();",
  ],
  invalid: [
    "z.array(z.string()).max(50);",
    "z.string().trim().min(8);",
    "const Name = z.string(); Name.max(40);",
    "z.string().max(2 * 1024);",
    "z.string().check(z.maxLength(40));",
    "z.string().refine((text) => text.length <= 280);",
    "if (byteLength(text) >= 1000) stop();",
  ],
});

refuses("number-text-reader", numberTextReaderRule, {
  valid: [
    "Number.parseInt(pair, 16);",
    String.raw`z.string().regex(/^[1-9]\d*$/u);`,
    "CanonicalNumberTextSchema.safeParse(text).success;",
    "Number.isInteger(row.count);",
    "z.string().transform(Number);",
    "z.string().regex(/^[a-z]+$/u).transform(Number);",
    String.raw`z.string().regex(/^\d+$/u);`,
    "z.coerce.number();",
  ],
  invalid: [
    "Number.parseInt(text, 10);",
    "parseInt(text);",
    "const ITEM = /^[1-9][0-9]*$/u;",
    "const id = Number(text); const isId = Number.isSafeInteger(id);",
    String.raw`const ITEM = /^[1-9]\d{0,15}$/u; ITEM.test(name);`,
    String.raw`z.string().regex(/^\d{1,9}$/u).max(LONG).transform(Number);`,
    String.raw`const DIGITS = /^\d+$/u; z.string().regex(DIGITS).transform((text) => Number(text));`,
    "z.string().regex(new RegExp('^[0-9]+$', 'u')).transform((text) => { return Number(text); });",
    String.raw`const Text = z.string().regex(/^\d+$/u); Text.transform((text) => +text);`,
  ],
});

refuses("retry-after-reader", retryAfterReaderRule, {
  valid: [
    'rateLimitResetAt(header("x-rate-limit-reset"), now);',
    "function pausedUntil(size) { return now + Number(size); } pausedUntil(file.size);",
    'retryAfterMs(headers.get("retry-after"), now);',
    "Number(limit.reset);",
    'const seconds = retryAfterMs(headers.get("retry-after"), now); Math.max(seconds * 2, 1);',
  ],
  invalid: [
    'function pausedUntil(header) { return now + Number(header ?? "60") * 1; } pausedUntil(answer.headers.get("retry-after"));',
    'const { "retry-after": seconds } = headers; const wait = 1000 * seconds;',
    'const reset = Number(header("x-rate-limit-reset") ?? "");',
    'wholeMillisecondsOf(response.headers.get("retry-after"));',
    'Number(answer.headers.get("Retry-After") ?? 0);',
    "Number.parseInt(retryAfter, 10);",
    "Date.parse(answer.retryAfter);",
    'const raw = headers.get("retry-after"); const wait = Number(raw);',
    'const raw = headers["retry-after"]; const wait = +raw;',
    'const raw = headers.get("retry-after")?.trim(); const wait = raw * 1000;',
    'new Date(header("retry-after"));',
  ],
});

refuses("page-cursor-read", pageCursorReadRule, {
  valid: [
    "let at = null; do { const page = await files.list(prefix, at, 100); remove(page.paths); at = page.cursor; } while (at !== null);",
    "const page = await files.list(prefix, at, 100); if (page.paths.length > 0) remove(page.paths); if (page.cursor !== null) go(page.cursor);",
    "const page = await files.list(prefix, at, 100); if (page.paths.length === 0 && page.cursor === null) stop();",
    "const page = await files.list(prefix, null, 100); go(page.paths, page.cursor);",
    "const { paths, cursor } = await files.list(prefix, at, 100);",
    "const page = await files.list(prefix, at, 100); send(page);",
    "const page = await files.list(prefix, at, 100); const { paths, cursor } = page;",
    "const rows = await store.list(prefix); send(rows.length);",
    "const { objects, truncated } = await bucket.list({ prefix });",
  ],
  invalid: [
    "async function all() { let at = null; for (;;) { const page = await files.list(prefix, at, 100); if (page.paths.length === 0) return; at = page.cursor; } }",
    "async function all() { let page = await files.list(prefix, null, 100); while (page.paths.length > 0) { page = await files.list(prefix, page.cursor, 100); } }",
    "const walk = async (at) => { const page = await files.list(prefix, at, 100); return !page.paths.length || page.cursor === null ? 0 : walk(page.cursor); };",
    "async function all(at) { const page = await files.list(prefix, at, 100); const { paths, cursor } = page; if (paths.length < 1 || cursor === null) return; await all(cursor); }",
    "const { paths } = await files.list(prefix, null, 1);",
    "const page = await files.list(prefix, null, 100); if (page.paths.length === 0) done();",
    "const page = await files.list(prefix, null, 100); const { paths } = page;",
    "const paths = (await files.list(prefix, null, 100)).paths;",
    "files.list(prefix, null, 100).then(({ paths }) => remove(paths));",
    "files.list(prefix, null, 100).then((page) => remove(page.paths));",
    "let page; page = await files.list(prefix, null, 100); remove(page.paths);",
    "const options = { prefix }; const { objects } = await bucket.list(options);",
  ],
});

refuses("no-growing-copy", noGrowingCopyRule, {
  valid: [
    "function walk(at, seen) { return walk(next(at), at === null ? seen : other); }",
    "function walk(at, seen) { seen.push(at); return walk(next(at), seen); }",
    "function walk(at, seen) { return other(next(at), [...seen, at]); }",
    "function walk(at) { return walk([...rows, at]); }",
    "function walk(at, options) { return walk(next(at), { ...options, depth: 1 }); }",
    "for (const row of rows) { copy = [...row, 1]; }",
  ],
  invalid: [
    "function walk(at, seen) { return walk(next(at), at === null ? seen : [...seen, at]); }",
    "function walk(at, seen) { return walk(next(at), at === null ? new Set([...seen, 1]) : seen); }",
    "const pages = async (cursor, rows = []) => pages(next, [...rows, await one(cursor)]);",
    "function walk(at, seen) { const all = [...seen, at]; return walk(next(at), all); }",
    "function walk(at, seen) { return walk(next(at), seen.concat(at)); }",
    "function walk({ at, seen }) { return walk({ at: next(at), seen: [...seen, at] }); }",
    "function walk(at, state) { return walk(next(at), { rows: [...state.rows, at] }); }",
    "function walk(at, seen) { return walk(next(at), new Set([...seen, at])); }",
    "function walk(at, seen) { return walk(next(at), { ...seen, [at]: true }); }",
    "function walk(at, seen) { return next(at).then((then) => walk(then, [...seen, at])); }",
    "class Tree { walk(at, seen) { return this.walk(next(at), [...seen, at]); } }",
    "let all = []; while (more()) { all = all.concat(read()); }",
  ],
});

refuses("no-route-pattern", noRoutePatternRule, {
  valid: [
    String.raw`const api = /^\/apiary/u;`,
    'const path = "/api/items";',
    'path.startsWith("/api/");',
    "get(`/api/topics/${key}`);",
  ],
  invalid: [
    String.raw`const uploads = /^\/api\/(?:restores|captures)\/\d+$/u;`,
    'path.startsWith("/api/restores");',
    'if (path === "/api/restores") upload();',
    'switch (path) { case "/api/restores": upload(); }',
    'const UPLOADS = new Set(["/api/restores", "/api/captures"]);',
    'const CACHES = { "/api/restores": "none", "/api/captures": "none" };',
    'const CACHES = new Map([["/api/restores", 1], ["/api/captures", 2]]);',
    'new RegExp("^/api/restores/[0-9]+$", "u");',
    "const START = '^/api/restores'; new RegExp(START);",
  ],
});

refuses("column-default", columnDefaultRule, {
  valid: [
    'text("name").notNull();',
    'text("note").notNull().default("");',
    'text("ids").notNull().default("[]");',
    'text("state", { enum: STATES }).notNull().default("waiting");',
    'integer("tries").notNull().default(0);',
    'integer("on", { mode: "boolean" }).default(true);',
  ],
  invalid: [
    'integer("days").notNull().default(7 * 24);',
    'integer("days").default(sql`30`);',
    'integer("floor").default(-1);',
    'text("language").notNull().default("en");',
    'text("model").default(sql``);',
    'text("theme").default(THEME);',
    'text("theme").$default(() => "dark");',
    'const column = text("theme"); column.default("dark");',
    'integer("days").notNull().default(30);',
  ],
});

refuses("no-sql-exclusion-list", noSqlExclusionListRule, {
  valid: [
    'import { inArray, not } from "drizzle-orm"; not(inArray(jobs.id, db.select({ id: kept.id }).from(kept)));',
    "sql`state in ('waiting', 'running')`;",
    "sql`id not in (select id from kept)`;",
    'import { ne } from "drizzle-orm"; ne(jobs.state, "done");',
    'import { and, ne } from "drizzle-orm"; and(ne(jobs.state, "done"), ne(jobs.kind, "sweep"));',
    "sql`${jobs.state} <> 'done' and ${jobs.kind} <> 'sweep'`;",
  ],
  invalid: [
    'import { inArray, not } from "drizzle-orm"; not(inArray(jobs.state, ["done", "failed"]));',
    'import { and, eq, not } from "drizzle-orm"; and(not(eq(jobs.state, "done")), not(eq(jobs.state, "failed")));',
    "sql`${jobs.state} NOT IN ('done', 'failed')`;",
    "sql`${jobs.state} not in\n ('done')`;",
    "sql`not (${jobs.state} in ('done', 'failed'))`;",
    "sql`${jobs.state} <> 'done' and ${jobs.state} <> 'failed'`;",
    "const CLOSED = sql`'done', 'failed'`; sql`state not in (${CLOSED})`;",
    "raw(\"state not in ('done', 'failed')\");",
    'import { notInArray } from "drizzle-orm"; notInArray(jobs.state, ["done", "failed"]);',
    'import { notInArray as outside } from "drizzle-orm"; const CLOSED = ["done"] as const; outside(jobs.state, CLOSED);',
    'import { and, ne } from "drizzle-orm"; and(ne(jobs.state, "done"), ne(jobs.state, "failed"));',
  ],
});

const SERVICES = [{ services: ["github", "x"], platforms: ["r2", "cloudflare"] }];

refuses(
  "service-limit",
  serviceLimitRule,
  {
    valid: [
      "const X_LIST = [1]; if (X_LIST.includes(size)) keep();",
      "if (size > FILE_BYTES) refuse();",
      "String(GITHUB_FILE_BYTES);",
      "read(answer, FILE_BYTES);",
    ],
    invalid: [
      "const GITHUB_FILE_BYTES = 100; const most = GITHUB_FILE_BYTES; if (size > most) refuse();",
      "if (count > LIMITS.github) refuse();",
      "if (size > MAX_GITHUB_BYTES) refuse();",
      "if (X_POSTS_MAX < posts.length) refuse();",
      "const isFull = await holdsMore(files, prefix, ENTRY_LIMITS.cloudflare);",
      "if (byteLength(key) > R2_KEY_BYTES) refuse();",
      "const most = X_POSTS_MAX; if (posts.length > most) refuse();",
      'import { GITHUB_FILE_BYTES as MOST } from "./limits.ts"; if (size > MOST) refuse();',
      "const most = Math.min(size, GITHUB_FILE_BYTES);",
      "z.string().max(X_NAME_MAX);",
      "read(answer, { limit: GITHUB_FILE_BYTES });",
      "function read(answer, limit = GITHUB_FILE_BYTES) {}",
    ],
  },
  { ...IN_JOBS, options: SERVICES },
);

refuses(
  "service-limit",
  serviceLimitRule,
  { valid: ["if (size > GITHUB_FILE_BYTES) refuse();"], invalid: [] },
  { filename: join(REPOSITORY_ROOT, "src/features/github/core/tree.ts"), options: SERVICES },
);

refuses(
  "service-limit",
  serviceLimitRule,
  {
    valid: ["if (byteLength(key) > R2_KEY_BYTES) refuse();"],
    invalid: ["if (size > GITHUB_FILE_BYTES) refuse();"],
  },
  { filename: join(REPOSITORY_ROOT, "src/targets/node/files.ts"), options: SERVICES },
);

refuses("lazy-entry", lazyEntryRule, {
  valid: [
    'const load = async () => { await import("./handlers.ts"); };',
    'import type { Env } from "./ports.ts"; const load = () => import("./handlers.ts");',
    'import { type Env } from "./ports.ts";',
    'export type { Env } from "./ports.ts";',
  ],
  invalid: [
    'const handlers = (() => import("./handlers.ts"))();',
    'const handlers = await (async function () { return await import("./handlers.ts"); })();',
    'import { report } from "./log.ts";',
    'import "./setup.ts";',
    'export { Room } from "./room.ts";',
    'export * from "./room.ts";',
    'const handlers = import("./handlers.ts");',
    'const { handle } = await import("./handlers.ts");',
  ],
});
