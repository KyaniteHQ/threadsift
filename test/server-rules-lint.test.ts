import { join } from "node:path";

import type { Rule } from "@oxlint/plugins";
import { RuleTester } from "oxlint/plugins-dev";
import { it } from "vitest";

import { finishReasonRule } from "../tools/oxlint/threadsift/rules/finish-reason.ts";
import { lazyEntryRule } from "../tools/oxlint/threadsift/rules/lazy-entry.ts";
import { noRoutePatternRule } from "../tools/oxlint/threadsift/rules/no-route-pattern.ts";
import { noSqlExclusionListRule } from "../tools/oxlint/threadsift/rules/no-sql-exclusion-list.ts";
import { retryAfterReaderRule } from "../tools/oxlint/threadsift/rules/retry-after-reader.ts";
import { roundedSqlCastRule } from "../tools/oxlint/threadsift/rules/rounded-sql-cast.ts";
import { serviceLimitRule } from "../tools/oxlint/threadsift/rules/service-limit.ts";
import { stopIsFinalRule } from "../tools/oxlint/threadsift/rules/stop-is-final.ts";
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
    "sql`cast(${spend.micros} / 10000 as integer)`;",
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

refuses("stop-is-final", stopIsFinalRule, {
  valid: [
    "export function watching() { const stopping = new AbortController(); let watcher; return { subscribe() { if (stopping.signal.aborted) throw new Error(); watcher ??= watch(); }, close() { stopping.abort(); watcher = undefined; } }; }",
    "class Poller { #stop = new AbortController(); #timer = null; ask() { this.#stop.signal.throwIfAborted(); this.#timer ??= make(); } shutdown() { this.#stop.abort(); this.#timer = null; } }",
    "class Pool { get() { if (this.stopped) throw new Error(); return (this.pool ??= make()); } stop() { this.pool = null; this.stopped = true; } }",
    "class Pool { get() { if (!this.stopped) { this.pool ??= make(); } return this.pool; } stop() { this.pool = null; this.stopped = true; } }",
    "class Poller { private stopped = false; private timer: Timer | null = null; ask() { if (this.stopped) return; this.timer ??= make(); } stop() { this.stopped = true; this.timer = null; } }",
    "class Poller { private timer: Timer | null = null; start() { if (this.timer !== null) return; this.timer = make(); } stop() { this.timer = null; } }",
    "class Poller { private state: State = idle; ask() { if (this.state.kind === 'idle') this.state = make(); } stop() { this.state = stopped; } }",
    "class Draft { private text: string | null = null; save(value: string) { this.text = value; } close() { this.text = null; } }",
  ],
  invalid: [
    "export function watching() { const stopping = new AbortController(); let watcher; return { subscribe() { watcher ??= watch(stopping.signal); }, close() { stopping.abort(); watcher = undefined; } }; }",
    "class Pool { get() { this.pool ??= make(); if (this.stopped) throw new Error(); return this.pool; } stop() { this.pool = null; this.stopped = true; } }",
    "class Pool { get() { if (this.stopped) this.note(); return (this.pool ??= make()); } stop() { this.pool = null; this.stopped = true; } }",
    "class Poller { #timer: Timer | null = null; read() { if (!this.#timer) this.#timer = make(); return this.#timer; } dispose() { this.#timer?.end(); this.#timer = null; } }",
    "function watching() { let watcher: Watcher | undefined; return { watch() { watcher ??= new Watcher(); }, close() { watcher?.close(); watcher = undefined; } }; }",
    "let pool: Pool | null = null; export function poolOf() { return (pool ??= new Pool()); } export async function closePool() { await pool?.drain(); pool = null; }",
    "class Poller { private timer: Timer | null = null; ask() { this.timer ||= make(); } private drop() { delete this.timer; } shutdown() { this.drop(); } }",
  ],
});

refuses("finish-reason", finishReasonRule, {
  valid: [
    "async function check(model) { const { stream } = await model.doStream({ prompt }); for await (const piece of stream) { if (piece.type === 'finish' && piece.finishReason.unified === 'length') return cut; } return ok; }",
    "async function check(model) { const answer = await model.doStream({ prompt }); let reason; for await (const piece of answer.stream) { if (piece.type === 'finish') reason = piece.finishReason; } return reason; }",
    "async function ask(model, options) { const { stream, request } = await model.doStream(options); return { stream, request }; }",
    "const Answer = z.object({ response: z.string(), finish_reason: z.string() }); async function ask(ai) { const { response, finish_reason } = Answer.parse(await ai.run(MODEL, { messages })); if (finish_reason === 'length') return cut; return response; }",
    "async function ask(url) { const { choices } = Completion.parse(await (await request(url)).json()); if (choices[0]?.finish_reason !== 'stop') return cut; return choices[0]?.message.content; }",
    "const first = choices[0]; statement.run(1, { name }); queue.run(task, { signal });",
    "async function ask() { const first = await generateText({ model }); refuse(first.finishReason); const second = await generateText({ model }); refuse(second.finishReason); return second.text; }",
    "async function ask() { const result = streamText({ model }); if ((await result.finishReason) !== 'stop') throw new Error(); return result.text; }",
    'const { text, finishReason } = await generateText({ model }); if (finishReason !== "stop") throw new Error("cut");',
    "export const wrap = { wrapGenerate: ({ doGenerate }) => doGenerate() };",
    "async function ask() { const answer = await generateText({ model }); return refused(answer) ?? answer.text; }\nfunction refused(answer) { return answer.finishReason === 'stop' ? null : 'cut'; }",
  ],
  invalid: [
    "const Answer = z.object({ response: z.string(), finish_reason: z.string() }); async function ask(ai) { const raw = await ai.run(MODEL, { messages: [prompt], stream: false }); return Answer.parse(raw).response; }",
    "async function ask(env) { const answer = await env.AI.run(MODEL, { prompt }); return answer.response; }",
    "async function ask(url) { const { choices } = Completion.parse(await (await request(url)).json()); return choices[0]?.message.content ?? ''; }",
    "async function ask(url) { const answer = await (await request(url)).json(); return answer.choices[0].delta.content; }",
    'async function ask() { const a = await generateText({ model }); if (a.finishReason !== "stop") throw new Error(); const b = await generateText({ model }); return b.text; }',
    'async function ask() { const { text, finishReason } = await generateText({ model }); if (finishReason !== "stop") throw new Error(); const more = (await generateText({ model })).text; return text + more; }',
    "async function ask() { const { text } = await generateText({ model }); return text; }",
    'import { generateObject as shaped } from "ai"; async function ask() { const { object } = await shaped({ model }); return object; }',
    "async function ask(model, options) { const { stream } = await model.doStream(options); let text = ''; for await (const part of stream) text += part.delta; return text; }",
    "async function ask(model, options) { const answer = await model.doStream(options); for await (const part of answer.stream) out(part); }",
    "const send = (prompt) => generateText({ model, prompt }); async function ask() { const { text } = await send('x'); return text; }",
  ],
});
