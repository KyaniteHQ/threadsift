import { join } from "node:path";

import type { Rule } from "@oxlint/plugins";
import { RuleTester } from "oxlint/plugins-dev";
import { it } from "vitest";

import { abortCheckedRule } from "../tools/oxlint/threadsift/rules/abort-checked.ts";
import { answerHeadersRule } from "../tools/oxlint/threadsift/rules/answer-headers.ts";
import { boundEncryptionRule } from "../tools/oxlint/threadsift/rules/bound-encryption.ts";
import { boundedWaitsRule } from "../tools/oxlint/threadsift/rules/bounded-waits.ts";
import { caughtErrorReadRule } from "../tools/oxlint/threadsift/rules/caught-error-read.ts";
import { keptPromiseRule } from "../tools/oxlint/threadsift/rules/kept-promise.ts";
import { literalReplacementRule } from "../tools/oxlint/threadsift/rules/literal-replacement.ts";
import { loopOverPagesRule } from "../tools/oxlint/threadsift/rules/loop-over-pages.ts";
import { noAwaitBeforeRethrowRule } from "../tools/oxlint/threadsift/rules/no-await-before-rethrow.ts";
import { outsideTextRule } from "../tools/oxlint/threadsift/rules/outside-text.ts";
import { safeListenersRule } from "../tools/oxlint/threadsift/rules/safe-listeners.ts";
import { scanInLoopRule } from "../tools/oxlint/threadsift/rules/scan-in-loop.ts";
import { REPOSITORY_ROOT } from "../tools/oxlint/threadsift/shared/bindings.ts";

RuleTester.describe = (_name, run) => {
  run();
};
RuleTester.it = (name, run) => {
  it(name, run);
};

const filename = join(REPOSITORY_ROOT, "src/targets/node/example.ts");

const tester = new RuleTester({
  languageOptions: { sourceType: "module", parserOptions: { lang: "ts" } },
});

interface Cases {
  readonly valid: ReadonlyArray<string>;
  readonly invalid: Readonly<Record<string, ReadonlyArray<string>>>;
}

function check(name: string, rule: Rule, { valid, invalid }: Cases): void {
  tester.run(name, rule, {
    valid: valid.map((code) => ({ code, filename })),
    invalid: Object.entries(invalid).flatMap(([messageId, codes]) =>
      codes.map((code) => ({ code, filename, errors: [{ messageId }] })),
    ),
  });
}

check("caught-error-read", caughtErrorReadRule, {
  valid: [
    "async function read() { try { return await file.get(); } catch (error) { if (error instanceof Gone) return null; throw error; } }",
    "async function read() { try { return await file.get(); } catch (error) { logFailure('unread', {}, error); return null; } }",
    "function parsed(text) { try { return JSON.parse(text); } catch { return null; } }",
    "function named(bytes) { try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return null; } }",
    "async function read(signal) { try { return await file.get(); } catch (error) { if (signal.aborted) return 'timeout'; throw error; } }",
    "void sent.catch(() => {}); sent.catch(() => {});",
  ],
  invalid: {
    blind: [
      "async function read() { try { return await file.get(); } catch { return null; } }",
      "async function read() { try { return await file.get(); } catch (error) { if (retries > 2) throw error; return null; } }",
      "function parsed(text) { try { return Schema.parse(JSON.parse(text)); } catch { return null; } }",
      "async function read() { const row = await db.get().catch(() => null); return row; }",
    ],
  },
});

check("literal-replacement", literalReplacementRule, {
  valid: [
    "text.replaceAll('a', () => value);",
    "text.replace(/(a)/u, '$1b');",
    String.raw`const MARK = '\u2060'; text.replace('a', MARK);`,
    "text.replaceAll(/[<>]/gu, encodeURIComponent);",
  ],
  invalid: { computed: ["text.replace('{name}', name);", "text.replaceAll(link, `<${shown}>`);"] },
});

check("abort-checked", abortCheckedRule, {
  valid: [
    "function wait(signal) { signal.throwIfAborted(); signal.addEventListener('abort', stop); }",
    "function wait(signal) { return new Promise((resolve) => { if (signal.aborted) resolve(); signal.addEventListener('abort', resolve); }); }",
    "button.addEventListener('click', stop);",
  ],
  invalid: {
    late: [
      "function wait(signal) { return new Promise((resolve) => { signal.addEventListener('abort', resolve); }); }",
      "function wait({ deadline }, other) { if (other.aborted) return; deadline.addEventListener('abort', stop); }",
    ],
  },
});

check("loop-over-pages", loopOverPagesRule, {
  valid: [
    "async function* pages() { let at = null; do { const page = await read(at); yield* page.rows; at = page.next; } while (at !== null); }",
    "function* walked(node) { yield node; for (const child of node.children) yield* walked(child); }",
    "async function all([first, ...rest]) { await run(first); return other(rest); }",
  ],
  invalid: {
    page: [
      "async function* pages(at) { const page = await read(at); yield* page.rows; yield* pages(page.next); }",
    ],
    element: [
      "async function all([first, ...rest]) { if (first === undefined) return []; return [await run(first), ...(await all(rest))]; }",
    ],
  },
});

const HTTP = 'import { createServer } from "node:http";';

check("bounded-waits", boundedWaitsRule, {
  valid: [
    "new DatabaseSync(path, { timeout: 5000 });",
    "new DatabaseSync(':memory:');",
    `${HTTP} createServer({ keepAliveTimeout: 65000 }, answer);`,
    "function stop() { setTimeout(() => server.closeAllConnections(), 1000); server.close(() => done()); }",
    "const load = () => import('./handler.ts');",
    "const controller = new AbortController(); send(controller.signal);",
    "async function all(reader) { const { done, value } = await reader.read(); }",
    "function ask(url: string, signal: AbortSignal | null) {}",
    "function ask(url: string, method?: string) {}",
  ],
  invalid: {
    busy: ["new DatabaseSync(path);", "new DatabaseSync(path, { readOnly: true });"],
    keepAlive: [`${HTTP} createServer(answer);`],
    drain: ["function stop() { server.close(() => done()); }"],
    module: ["async function load(path) { return await import(path); }"],
    never: ["send(url, new AbortController().signal);"],
    forgotten: [
      "function ask(url: string, signal?: AbortSignal) {}",
      "interface Asking { readonly url: string; readonly attempt?: AbortSignal | undefined }",
    ],
    blocked: ["setTimeout(() => { controller.abort(); }, 8000);"],
    chunk: [
      "async function start(reader) { const { value } = await reader.read(); return value; }",
    ],
  },
});

const SPAWN = 'import { spawn } from "node:child_process";';

const WORKER = 'import { Worker } from "node:worker_threads";';

check("safe-listeners", safeListenersRule, {
  valid: [
    `${SPAWN} const child = spawn("git"); child.once("error", fail); child.stdout.on("data", keep);`,
    `${WORKER} const worker = new Worker(file); const forget = () => idle.delete(worker); worker.once("error", forget);`,
    "socket.on('message', (data) => { const parsed = Schema.safeParse(data); });",
    "socket.on('message', (data) => { try { Schema.parse(data); } catch (error) { fail(error); } });",
    "setImmediate(next);",
  ],
  invalid: {
    errorFirst: [
      `${SPAWN} const child = spawn("git"); child.stdin.end(text); child.once("error", fail);`,
      `${WORKER} const worker = new Worker(file); worker.postMessage(job); worker.once("error", fail);`,
    ],
    throws: [
      "socket.on('message', (data) => { settle(Schema.parse(data)); });",
      "socket.on('close', (code) => { if (code !== 0) throw new Error('closed'); });",
    ],
    turn: [`${SPAWN} setImmediate(() => answer(output));`],
  },
});

check("answer-headers", answerHeadersRule, {
  valid: [
    "c.json({ error }, 401, challengeOf('missing'));",
    "c.body(null, 405, { Allow: 'GET' });",
    "const ASSET = { 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' };",
    "const PAGE = { ...ASSET, 'Cache-Control': 'no-cache' };",
    "const PRIVATE = { 'Cache-Control': 'no-store' };",
    "c.header('Retry-After', '5');",
    "const refusal = { status: 401, challenge: 'unknown' };",
    "send({ ...REQUEST_HEADERS, 'accept-encoding': 'gzip' });",
    "const zip = ports.sizedBody(stream, size); c.body(zip, 200, { 'content-length': String(size) });",
  ],
  invalid: {
    challenge: [
      "c.text('Sign in', 401);",
      "const REFUSED = { status: 401, error: 'Wrong token' };",
    ],
    allow: ["c.json({ error }, 405);"],
    guess: ["const FEED = { 'Cache-Control': 'public, max-age=60' };"],
    byHand: ["c.header('cache-control', 'private');"],
    tooEarly: [
      "const found = (path, c) => { for (const [name, value] of rules) c.header(name, value); };",
    ],
    spread: ["send({ 'content-type': 'application/json', ...caller });"],
    length: ["c.body(image, 200, { 'Content-Length': String(size) });"],
  },
});

check("scan-in-loop", scanInLoopRule, {
  valid: [
    "const byId = new Map(rows.map((row) => [row.id, row])); for (const id of ids) use(byId.get(id));",
    "for (const thread of threads) use(thread.replies.find((reply) => reply.id === thread.top));",
    "for (const name of names) if (KINDS.some((kind) => kind === name)) use(name);",
    "const first = rows.find((row) => row.id === id);",
    "for (const id of ids) use(rows.filter((row) => row.state === 'ready'));",
  ],
  invalid: {
    scan: [
      "for (const id of ids) use(rows.find((row) => row.id === id));",
      "const left = saved.filter((item) => !sent.some(({ id }) => id === item.id));",
    ],
  },
});

check("outside-text", outsideTextRule, {
  valid: [
    "const At = z.iso.datetime({ offset: true }).transform((value) => Date.parse(value));",
    "const start = Date.parse(`${day}T00:00:00Z`);",
    "const bare = /[?#]/u.test(address);",
    "for (let link = error; link instanceof Error && !seen.has(link); link = link.cause) seen.add(link);",
  ],
  invalid: {
    date: ["const at = Date.parse(headers.get('last-modified'));"],
    mark: ["if (link.search === '') keep(link);", "const plain = '' === url.hash;"],
    cause: ["while (error !== undefined) { error = error.cause; }"],
    depth: ["const Folder = z.lazy(() => z.object({ folders: z.array(Folder) }));"],
  },
});

check("kept-promise", keptPromiseRule, {
  valid: [
    "let page: string | undefined; const read = () => (page ??= draw());",
    "let kept: Promise<Page> | undefined; const read = () => (kept ??= load().catch(forget));",
  ],
  invalid: {
    forever: ["let tree: Promise<Tree> | null = null; const read = () => (tree ??= loadTree());"],
  },
});

check("bound-encryption", boundEncryptionRule, {
  valid: ["crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, bytes);"],
  invalid: { unbound: ["crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes);"] },
});

check("no-await-before-rethrow with a call that does not wait", noAwaitBeforeRethrowRule, {
  valid: [
    "try { run(); } catch (error) { undo(file); throw error; }",
    "try { run(); } catch (error) { failures.push(error); throw error; }",
    "try { run(); } catch (error) { try { file.close(); } catch (late) { report(late); } throw error; }",
  ],
  invalid: { callBeforeRethrow: ["try { run(); } catch (error) { file.close(); throw error; }"] },
});
