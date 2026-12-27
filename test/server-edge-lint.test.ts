import { abortCheckedRule } from "../tools/oxlint/threadsift/rules/abort-checked.ts";
import { boundedWaitsRule } from "../tools/oxlint/threadsift/rules/bounded-waits.ts";
import { caughtErrorReadRule } from "../tools/oxlint/threadsift/rules/caught-error-read.ts";
import { keptPromiseRule } from "../tools/oxlint/threadsift/rules/kept-promise.ts";
import { loopOverPagesRule } from "../tools/oxlint/threadsift/rules/loop-over-pages.ts";
import { noAwaitBeforeRethrowRule } from "../tools/oxlint/threadsift/rules/no-await-before-rethrow.ts";
import { safeListenersRule } from "../tools/oxlint/threadsift/rules/safe-listeners.ts";
import { scanInLoopRule } from "../tools/oxlint/threadsift/rules/scan-in-loop.ts";
import { stoppableWaitsRule } from "../tools/oxlint/threadsift/rules/stoppable-waits.ts";
import { wholeStreamRule } from "../tools/oxlint/threadsift/rules/whole-stream.ts";
import { checkRule } from "./lint-cases.ts";

checkRule("caught-error-read", caughtErrorReadRule, {
  valid: [
    "async function read() { try { return await file.get(); } catch (error) { if (error instanceof Gone) return null; throw error; } }",
    "async function read() { try { return await file.get(); } catch (error) { logFailure('unread', {}, error); return null; } }",
    "function parsed(text) { try { return JSON.parse(text); } catch { return null; } }",
    "function named(bytes) { try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return null; } }",
    "async function read(signal) { try { return await file.get(); } catch (error) { if (signal.aborted) return 'timeout'; throw error; } }",
    "void sent.catch(() => {}); sent.catch(() => {});",
    "const forget = (error) => { report(error); }; save(row).catch(forget);",
  ],
  invalid: {
    blind: [
      "async function read() { try { return await file.get(); } catch { return null; } }",
      "async function read() { try { return await file.get(); } catch (error) { if (retries > 2) throw error; return null; } }",
      "async function read() { try { return await file.get(); } catch (error) { void error; return null; } }",
      "function parsed(text) { try { return Schema.parse(JSON.parse(text)); } catch { return null; } }",
      "async function read() { const row = await db.get().catch(() => null); return row; }",
      "const nothing = () => null; const row = db.get().catch(nothing);",
      "const row = db.get().then((found) => found, () => null);",
      "save(row).catch(() => {});",
      "void save(row).catch(() => {});",
    ],
  },
});

checkRule("abort-checked", abortCheckedRule, {
  valid: [
    "function wait(signal) { signal.throwIfAborted(); signal.addEventListener('abort', stop); }",
    "function wait(signal) { return new Promise((resolve) => { if (signal?.aborted === true) resolve(); signal?.addEventListener('abort', resolve); }); }",
    "button.addEventListener('click', stop);",
  ],
  invalid: {
    late: [
      "function wait(signal) { return new Promise((resolve) => { signal.addEventListener('abort', resolve); }); }",
      "function wait({ deadline }, other) { if (other.aborted) return; deadline.addEventListener('abort', stop); }",
      "function wait(signal) { const late = signal.aborted; signal.addEventListener('abort', stop); }",
      "async function wait(signal) { signal.throwIfAborted(); await open(); signal.addEventListener('abort', stop); }",
      "function wait(signal) { signal.onabort = stop; }",
      "import { once } from 'node:events'; async function wait(signal) { await once(signal, 'abort'); }",
    ],
  },
});

checkRule("loop-over-pages", loopOverPagesRule, {
  valid: [
    "async function* pages() { let at = null; do { const page = await read(at); yield* page.rows; at = page.next; } while (at !== null); }",
    "function* walked(node) { yield node; for (const child of node.children) yield* walked(child); }",
    "async function all([first, ...rest]) { await run(first); return other(rest); }",
    "function names(node) { return [...names(node.left), ...names(node.right)]; }",
    "function flat(node) { return [node, ...node.children.flatMap((child) => flat(child))]; }",
  ],
  invalid: {
    page: [
      "async function* pages(at) { const page = await read(at); yield* page.rows; yield* pages(page.next); }",
    ],
    element: [
      "async function all([first, ...rest]) { if (first === undefined) return []; return [await run(first), ...(await all(rest))]; }",
      "async function rows(at) { const page = await read(at); return page.next === null ? page.rows : [...page.rows, ...(await rows(page.next))]; }",
      "async function rows(at) { const page = await read(at); const later = await rows(page.next); return [...page.rows, ...later]; }",
      "const rows = async (at) => { const page = await read(at); return page.rows.concat(await rows(page.next)); };",
      "async function rows(at, found = []) { const page = await read(at); return page.next === null ? found : rows(page.next, [...found, ...page.rows]); }",
      "async function rows(at, found) { const page = await read(at); return page.next === null ? found : await rows(page.next, found.concat(page.rows)); }",
    ],
  },
});

const HTTP = 'import { createServer } from "node:http";';

checkRule("bounded-waits", boundedWaitsRule, {
  valid: [
    "new DatabaseSync(path, { timeout: 5000 });",
    "const options = { timeout: 5000 }; new DatabaseSync(path, options);",
    "new DatabaseSync(':memory:');",
    HTTP + " createServer({ keepAliveTimeout: 65000 }, answer);",
    HTTP + " const server = createServer(answer); server.keepAliveTimeout = 65000;",
    "function stop() { setTimeout(() => server.closeAllConnections(), 1000); server.close(() => done()); }",
    "socket.close(1000);",
    "const load = () => import('./handler.ts');",
    "function within(step) { return new Promise((resolve, reject) => { setTimeout(() => reject(late), 9000); step().then(resolve, reject); }); } const load = (path) => within(() => import(path));",
  ],
  invalid: {
    busy: [
      "new DatabaseSync(path);",
      "new DatabaseSync(path, { readOnly: true });",
      "new DatabaseSync(path, { timeout: 0 });",
      "import * as sqlite from 'node:sqlite'; new sqlite.DatabaseSync(path);",
    ],
    keepAlive: [
      HTTP + " createServer(answer);",
      "import http from 'node:http'; http.createServer(answer).listen(80);",
      "import { serve as open } from '@hono/node-server'; const options = { port }; open(options);",
    ],
    drain: [
      "function stop() { server.close(() => done()); }",
      "function stop() { return new Promise((resolve) => { server.close(resolve); }); }",
      "function stop() { const forced = server.closeAllConnections; server.close(() => done()); }",
    ],
    module: [
      "async function load(path) { return await import(path); }",
      "const loads = paths.map((path) => import(path));",
      "function timed(step) { setTimeout(() => log.write(), 9000); return step(); } const load = (path) => timed(() => import(path));",
    ],
  },
});

checkRule("stoppable-waits", stoppableWaitsRule, {
  valid: [
    "const controller = new AbortController(); send(controller.signal); stop = () => controller.abort();",
    "const controller = new AbortController(); running.set(id, controller);",
    "class Reader { shutdown = new AbortController(); stop() { this.shutdown.abort(); } read() { send(this.shutdown.signal); } }",
    "function ask(url: string, signal: AbortSignal | null) {}",
    "function ask(url: string, method?: string) {}",
    "new Promise((resolve) => { const timer = setTimeout(done, 10); signal.addEventListener('abort', () => clearTimeout(timer)); });",
  ],
  invalid: {
    never: [
      "send(url, new AbortController().signal);",
      "const controller = new AbortController(); send(url, { signal: controller.signal });",
      "const { signal } = new AbortController(); send(url, signal);",
      "class Reader { shutdown = new AbortController(); read() { send(this.shutdown.signal); } }",
    ],
    forgotten: [
      "function ask(url: string, signal?: AbortSignal) {}",
      "interface Asking { readonly url: string; readonly attempt?: AbortSignal | undefined }",
      "class Asking { signal?: AbortSignal; }",
    ],
    blocked: [
      "setTimeout(() => { controller.abort(); }, 8000);",
      "const stop = () => controller.abort(); setTimeout(stop, 8000);",
      "setTimeout(controller.abort.bind(controller), 8000);",
    ],
    pause: [
      "const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));",
      "await new Promise<void>((resolve) => { setTimeout(() => { resolve(); }, 500); });",
      "import { setTimeout as delay } from 'node:timers/promises'; await delay(500);",
    ],
  },
});

checkRule("whole-stream", wholeStreamRule, {
  valid: [
    "async function all(reader) { for (;;) { const { done, value } = await reader.read(); if (done) return; keep(value); } }",
    "new ReadableStream({ pull: async (to) => { const { done, value } = await reader.read(); if (!done) to.enqueue(value); } });",
    "const row = await store.read();",
  ],
  invalid: {
    chunk: [
      "async function start(reader) { const { value } = await reader.read(); return value; }",
      "async function start(body) { const { done, value } = await body.getReader().read(); return done ? null : value; }",
      "async function start(body) { const reader = body.getReader(); const first = await reader.read(); return first.value; }",
      "const start = (reader) => reader.read().then(({ value }) => decode(value));",
    ],
  },
});

const SPAWN = 'import { spawn } from "node:child_process";';

const WORKER = 'import { Worker } from "node:worker_threads";';

checkRule("safe-listeners", safeListenersRule, {
  valid: [
    SPAWN +
      ' const child = spawn("git"); child.once("error", fail); child.stdout.on("data", keep);',
    SPAWN +
      ' const child = spawn("git"); child.once("error", fail); child.on("exit", arm); child.on("close", read);',
    WORKER +
      ' const worker = new Worker(file); const forget = () => idle.delete(worker); worker.once("error", forget);',
    "socket.on('message', (data) => { const parsed = Schema.safeParse(data); });",
    "socket.on('message', (data) => { try { Schema.parse(data); } catch (error) { fail(error); } });",
    "setImmediate(next);",
  ],
  invalid: {
    errorFirst: [
      SPAWN + ' const child = spawn("git"); child.stdin.end(text); child.once("error", fail);',
      SPAWN + ' const { stdout } = spawn("git"); stdout.on("data", keep);',
      SPAWN + ' spawn("git").unref();',
      'import * as processes from "node:child_process"; const child = processes.spawn("git"); child.unref();',
      WORKER +
        ' const worker = new Worker(file); worker.postMessage(job); worker.once("error", fail);',
    ],
    throws: [
      "socket.on('message', (data) => { settle(Schema.parse(data)); });",
      "socket.on('close', (code) => { if (code !== 0) throw new Error('closed'); });",
      "function read(data) { settle(JSON.parse(data)); } socket.on('message', read);",
      "port.onmessage = ({ data }) => { settle(JSON.parse(data)); };",
    ],
    turn: [
      SPAWN + " setImmediate(() => answer(output));",
      SPAWN + " process.nextTick(answer);",
      SPAWN + " setTimeout(() => answer(output), 0);",
      SPAWN +
        ' const child = spawn("git"); child.once("error", fail); child.on("exit", () => answer(output));',
      SPAWN +
        ' const child = spawn("git"); child.once("error", fail); child.on("exit", () => answer(output)); server.on("close", stop);',
    ],
  },
});

checkRule("scan-in-loop", scanInLoopRule, {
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
      "for (const id of ids) { const same = (row) => row.id === id; use(rows.findIndex(same)); }",
      "for (const id of ids) for (const row of rows) if (row.id === id) use(row);",
      "ids.forEach((id) => { use(rows.filter((row) => row.id !== id)); });",
    ],
  },
});

checkRule("kept-promise", keptPromiseRule, {
  valid: [
    "let page: string | undefined; const read = () => (page ??= draw());",
    "let kept: Promise<Page> | undefined; const read = () => (kept ??= load().catch(forget));",
    "let kept: Promise<Page> | undefined; const forget = () => { kept = undefined; };",
    "const pages = new Map<string, Promise<Page>>(); const read = (at) => { const started = load(at); pages.set(at, started); started.catch(() => pages.delete(at)); };",
    "let load: () => Promise<Page>; const use = (next) => { load = next; };",
  ],
  invalid: {
    forever: [
      "let tree: Promise<Tree> | null = null; const read = () => (tree ??= loadTree());",
      "let tree: Promise<Tree> | null = null; const read = () => { if (tree === null) tree = loadTree(); return tree; };",
      "class Trees { private tree: Promise<Tree> | undefined; read() { return (this.tree ??= loadTree()); } }",
      "const pages = new Map<string, Promise<Page>>(); const read = (at) => { pages.set(at, load(at)); };",
      "let kept: Promise<string> | undefined; const read = () => (kept ??= load().then((page) => page.text));",
    ],
  },
});

checkRule("no-await-before-rethrow with a call that does not wait", noAwaitBeforeRethrowRule, {
  valid: [
    "try { run(); } catch (error) { undo(file); throw error; }",
    "try { run(); } catch (error) { failures.push(error); throw error; }",
    "try { run(); } catch (error) { try { file.close(); } catch (late) { report(late); } throw error; }",
  ],
  invalid: {
    callBeforeRethrow: [
      "try { run(); } catch (error) { file.close(); throw error; }",
      "try { run(); } catch (error) { void file.close(); throw error; }",
      "import { unlinkSync } from 'node:fs'; try { run(); } catch (error) { unlinkSync(path); throw error; }",
    ],
  },
});
