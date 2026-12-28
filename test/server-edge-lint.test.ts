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
import { checkRule, filename, tester } from "./lint-cases.ts";

const HELPERS = {
  helpers: true,
  cannotThrow: { "src/core/kernel/failure-log.ts": ["logFailure"] },
};

checkRule("caught-error-read", caughtErrorReadRule, {
  valid: [
    "async function read() { try { return await file.get(); } catch (error) { if (error instanceof Gone) return null; throw error; } }",
    "async function read() { try { return await file.get(); } catch (error) { logFailure('unread', {}, error); return null; } }",
    "function parsed(text) { try { return JSON.parse(text); } catch { return null; } }",
    "function named(bytes) { try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return null; } }",
    "async function read(signal) { try { return await file.get(); } catch (error) { if (signal.aborted) return 'timeout'; throw error; } }",
    "void sent.catch(() => {}); sent.catch(() => {});",
    "const forget = (error) => { report(error); }; save(row).catch(forget);",
    "const text = new TextDecoder(); function named(bytes) { try { return text.decode(bytes); } catch { return null; } }",
    "async function all() { const settled = await Promise.allSettled(work); return settled.map((result) => result.status === 'fulfilled' ? result.value : errorClassOf(result.reason)); }",
    "async function all() { const settled = await Promise.allSettled(work); for (const { status, reason } of settled) { if (status === 'rejected') note(reason); } }",
    "async function all() { await Promise.allSettled(work); }",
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
      "async function read() { try { await save(); } catch (error) { return result.error; } }",
      "save(row).catch((error) => ({ error: 'unsaved' }));",
      "void save(row).catch(() => {});",
      "function read() { try { return file.decode(); } catch { return null; } }",
    ],
    dropped: [
      "async function all() { const settled = await Promise.allSettled(work); return settled.map((result) => result.status === 'fulfilled' ? result.value : 'failed'); }",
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
      "import { once } from 'node:events'; async function wait(signal) { await once(signal, 'abort'); if (signal.aborted) return; }",
      "import { once } from 'node:events'; async function wait(signal) { await once(signal, 'abort'); }",
    ],
  },
});

checkRule("loop-over-pages", loopOverPagesRule, {
  valid: [
    "let state = start; for (const step of steps) { state = { ...state, at: step }; }",
    "async function attempt(left) { const found = await ask(); return found ?? (left === 0 ? null : attempt(left - 1)); }",
    "async function state(run) { const next = await step(run); return next.done ? next : state(next); }",
    "const all = []; for (const page of pages) { all.push(...page.rows); }",
    "for (const page of pages) { const both = [...first, ...page.rows]; use(both); }",
    "let rest = text; while (rest !== '') { const at = cut(rest); rest = rest.slice(at); }",
    "async function* pages() { let at = null; do { const page = await read(at); yield* page.rows; at = page.next; } while (at !== null); }",
    "function* walked(node) { yield node; for (const child of node.children) yield* walked(child); }",
    "async function all([first, ...rest]) { await run(first); return other(rest); }",
    "function names(node) { return [...names(node.left), ...names(node.right)]; }",
    "function flat(node) { return [node, ...node.children.flatMap((child) => flat(child))]; }",
  ],
  invalid: {
    page: [
      "async function rows(api, page = 1) { const read = await api.get(page); keep(read.rows); if (read.more) await rows(api, page + 1); }",
      "async function size(db, offset = 0) { const rows = await db.page(offset); return rows.length === 0 ? 0 : rows.length + (await size(db, offset + rows.length)); }",
      "async function count(cursor, found) { const page = await list(cursor); found.push(...page.keys); return page.cursor === null ? found : count(page.cursor, found); }",
      "function count(cursor, seen) { return list(cursor).then((page) => page.more ? count(page.cursor, seen + page.size) : seen); }",
      "async function rows(after, found) { const read = await list(after); const last = read.at(-1); found.push(...read); return last === undefined ? found : rows(last.key, found); }",
      "async function rows(pass) { const page = await list(pass); return page.done ? pass : rows({ ...pass, cursor: page.last }); }",
      "async function* pages(at) { const page = await read(at); yield* page.rows; yield* pages(page.next); }",
    ],
    element: [
      "let byKey = {}; for (const row of rows) { byKey = { ...byKey, [row.key]: row }; }",
      "let all = []; for (const page of pages) { all = [...all, ...page.rows]; }",
      "let all = []; do { const page = await list(at); all = all.concat(page.rows); at = page.next; } while (at !== null);",
      "let open = [root]; while (open.length > 0) { const [first, ...rest] = open; open = [...rest, ...childrenOf(first)]; }",
      "let left = names; while (left.length > 0) { use(left[0]); left = left.slice(1); }",
      "const all = pages.reduce((found, page) => found.concat(page.rows), []);",
      "async function all([first, ...rest], known) { const found = await ask(first); return first === undefined ? known : all(rest, found ? [...known, found] : known); }",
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
    "import { createServer } from 'node:net'; const server = createServer(); server.close(() => done());",
    "import { createServer } from 'node:net'; import type { Server as Web } from 'node:http'; const { server } = await open(() => createServer()); server.close(() => done()); function stop(web: Web) { web.close(done); web.closeAllConnections(); }",
    "import type { Server } from 'node:net'; import { Agent } from 'node:http'; function stop(server: Server) { server.close(done); }",
    "const load = (path) => Promise.race([import(path), expired]);",
    "async function load(path) { const loading = import(path); return Promise.race([loading, expired]); }",
    "import { createServer } from 'node:http'; const server = createServer(answer); server.keepAliveTimeout = 65000; const other = createServer({ keepAliveTimeout: 9 }, answer);",
    "function stop() { server.close(() => done()); server.closeAllConnections(); }",
    "fileWatcher.close(() => done());",
    "const drop = (held) => { setTimeout(() => held.closeAllConnections(), 9); }; function stop() { drop(server); server.close(done); }",
    "function stop() { server.close(); }",
    "new DatabaseSync(path, { timeout: 5000 });",
    "const options = { timeout: 5000 }; new DatabaseSync(path, options);",
    "new DatabaseSync(':memory:');",
    HTTP + " createServer({ keepAliveTimeout: 65000 }, answer);",
    HTTP + " const server = createServer(answer); server.keepAliveTimeout = 65000;",
    "function stop() { setTimeout(() => server.closeAllConnections(), 1000); server.close(() => done()); }",
    "socket.close(1000);",
    "const load = () => import('./handler.ts');",
    "import { FOLDER } from './files.ts'; const CONFIG = `${FOLDER}/wxt.config.ts`; const load = () => import(`../${CONFIG}`);",
    "function within(step) { return new Promise((resolve, reject) => { setTimeout(() => reject(late), 9000); step().then(resolve, reject); }); } const load = (path) => within(() => import(path));",
  ],
  invalid: {
    busy: [
      "new DatabaseSync(path);",
      "new DatabaseSync(path, { readOnly: true });",
      "new DatabaseSync(path, { timeout: 0 });",
      "import * as sqlite from 'node:sqlite'; new sqlite.DatabaseSync(path);",
      "import { DatabaseSync as Store } from 'node:sqlite'; new Store(path);",
    ],
    keepAlive: [
      "import { createServer } from 'node:http'; const a = createServer(answer); const b = createServer(answer); b.keepAliveTimeout = 65000;",
      HTTP + " createServer(answer);",
      "import http from 'node:http'; http.createServer(answer).listen(80);",
      "import { Server } from 'node:http'; const web = new Server(answer);",
      "import { serve as open } from '@hono/node-server'; const options = { port }; open(options);",
    ],
    drain: [
      "function stop() { aServer.close((done) => finish(done)); setTimeout(() => bServer.closeAllConnections(), 9000); }",
      "const stop = () => promisify(server.close.bind(server))();",
      "import { once } from 'node:events'; async function stop() { server.close(); await once(server, 'close'); }",
      "async function stop(web: Server) { await web[Symbol.asyncDispose](); }",
      "import { connect } from 'node:net'; import type { Server as Target } from 'node:http'; function stop(target: Target) { target.close(() => done()); }",
      "async function stop(web: Server) { await new Promise((resolve) => { web.close(resolve); }); }",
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
    "import { setTimeout } from 'node:timers/promises'; async function settle(work, waiting) { await Promise.race([work, setTimeout(8000, undefined, { signal: waiting.signal })]); }",
    "import { setTimeout } from 'node:timers/promises'; async function back(off) { await setTimeout(off); await send(); }",
    "async function bounded(work) { let timer; const late = new Promise((resolve) => { timer = setTimeout(resolve, 8000); }); try { await Promise.race([work, late]); } finally { clearTimeout(timer); } }",
    "function bounded(work) { return new Promise((resolve, reject) => { const timer = setTimeout(reject, 8000); work.then(resolve, reject).finally(() => { clearTimeout(timer); }); }); }",
    "function pausing(milliseconds) { return new Promise((resolve) => { setTimeout(resolve, milliseconds); }); }",
    "async function bounded(work) { using timer = setTimeout(give, 8000); await Promise.race([work, new Promise((resolve) => { timer.ref(); resolve(); })]); }",
    "async function bounded(work) { let timer; const late = new Promise((resolve) => { timer = setTimeout(resolve, 8000); timer.unref(); }); await Promise.race([work, late]); }",
    "async function either(work, signal) { await Promise.race([work, pause(8000, signal)]); }",
    "async function first(work) { await Promise.race([work, new Promise((resolve) => { setTimeout(resolve, 8000).unref(); })]); }",
    "async function rig(work) { const expired = Promise.withResolvers(); const timer = setTimeout(() => expired.reject(new Error('late')), 8000); try { return await Promise.race([work(), expired.promise]); } finally { clearTimeout(timer); } }",
    "function heard(port) { const { promise, resolve } = Promise.withResolvers(); const timer = setTimeout(() => resolve(null), 8000); port.once('message', (text) => { clearTimeout(timer); resolve(text); }); return promise; }",
    "async function written(work) { let timer; const late = new Promise((resolve) => { timer = setTimeout(resolve, 8000); }); try { await Promise.race([work, late]); clearTimeout(timer); } catch (error) { clearTimeout(timer); throw error; } }",
    "function paused(port) { const { promise, resolve } = Promise.withResolvers(); setTimeout(resolve, 8000); return promise; }",
    "async function retried(work) { try { await work(); } catch { let timer; const late = new Promise((resolve) => { timer = setTimeout(resolve, 8000); }); try { await Promise.race([work(), late]); } finally { clearTimeout(timer); } } }",
    "function doubled(work, items) { return new Promise((resolve) => { setTimeout(resolve, 8000); items.resolve(work); }); }",
  ],
  invalid: {
    abandoned: [
      "import { setTimeout } from 'node:timers/promises'; async function settle(work) { await Promise.race([work, setTimeout(8000)]); }",
      "import { setTimeout as delay } from 'node:timers/promises'; const GRACE = 8000; async function settle(work) { const late = delay(GRACE, 'late'); return Promise.any([work, late]); }",
      "import * as timers from 'node:timers/promises'; async function settle(work) { const racers = [work, timers.setTimeout(8000).then(give)]; await Promise.race(racers); }",
      "import { scheduler } from 'node:timers/promises'; async function settle(work) { await Promise.race([work, scheduler.wait(8000)]); }",
      "async function settle(work) { await Promise.race([work, new Promise((_, reject) => { setTimeout(() => reject(new Error('late')), 8000); })]); }",
      "const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)); async function settle(work) { await Promise.race([work, sleep(8000)]); }",
      "import { pause as sleep } from '../../core/contract/pause.ts'; const none = null; async function settle(work) { const late = sleep(8000, none); await Promise.race([work, late]); }",
      "function stop(timer) { clearTimeout(timer); } function run(work) { return new Promise((resolve) => { const timer = setTimeout(resolve, 8000); work.then(resolve); }); }",
      "import { setTimeout } from 'node:timers/promises'; async function settle(work) { await Promise.race([work, setTimeout(8000, undefined, { signal: undefined })]); }",
      "import { setTimeout } from 'node:timers/promises'; async function settle(work) { await Promise.race([work, setTimeout(8000, 'late', undefined)]); }",
      "function first(port) { return new Promise((resolve, reject) => { const early = setTimeout(resolve, 10); setTimeout(reject, 8000); port.once('close', () => { clearTimeout(early); }); }); }",
      "async function settle(work) { await Promise.race([work, pause(8000, null)]); }",
      "class Loop { overdue() { let timer; return new Promise((resolve) => { timer = window.setTimeout(resolve, 8000); }); } async stop(work) { await Promise.race([work, this.overdue()]); } }",
      "function settle(work) { return new Promise((resolve) => { setTimeout(resolve, 8000); work.then(resolve); }); }",
      "function settle(work) { return new Promise((resolve, reject) => { const timer = setTimeout(() => reject(new Error('late')), 8000); work.then(resolve, reject); }); }",
      "async function written(work) { let timer; const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('late')), 8000); }); try { await Promise.race([work, late]); } catch (error) { clearTimeout(timer); throw error; } }",
      "function written(work) { let timer; const late = new Promise((resolve) => { timer = setTimeout(resolve, 8000); }); return Promise.race([work, late]).catch((error) => { clearTimeout(timer); throw error; }); }",
      "async function parsed(work) { const { promise: expired, resolve } = Promise.withResolvers(); setTimeout(resolve, 8000, null); return await Promise.race([work, expired]); }",
      "async function parsed(work) { const expired = Promise.withResolvers(); setTimeout(() => expired.reject(new Error('late')), 8000); return await Promise.race([work(), expired.promise]); }",
      "function heard(port) { const { promise, resolve } = Promise.withResolvers(); setTimeout(() => resolve(null), 8000); port.once('message', resolve); return promise; }",
    ],
    never: [
      "send(url, new AbortController().signal);",
      "const controller = new AbortController(); send(url, { signal: controller.signal });",
      "const { signal } = new AbortController(); send(url, signal);",
      "class Reader { shutdown = new AbortController(); read() { send(this.shutdown.signal); } }",
    ],
  },
});

checkRule("whole-stream", wholeStreamRule, {
  valid: [
    "const stream = new ReadableStream({ async pull(to) { const { done, value } = await reader.read(); if (done) to.close(); else to.enqueue(value); } });",
    "async function all(body) { for await (const chunk of body) { keep(chunk); if (full()) break; } }",
    "async function pump(reader) { const { done, value } = await reader.read(); if (done) return; keep(value); await pump(reader); }",
    "async function all(reader) { for (;;) { const { done, value } = await reader.read(); if (done) return; keep(value); } }",
    "new ReadableStream({ pull: async (to) => { const { done, value } = await reader.read(); if (!done) to.enqueue(value); } });",
    "const row = await store.read();",
  ],
  invalid: {
    chunk: [
      "import { once } from 'node:events'; async function start(stream) { const [first] = await once(stream, 'data'); return first; }",
      "async function start(body) { const chunks = body.values(); const { value } = await chunks.next(); return value; }",
      "async function copy(reader, out) { const { done, value } = await reader.read(); if (!done) out.enqueue(value); out.close(); }",
      "async function start(body) { for await (const chunk of body) return chunk; }",
      "async function start(body) { const first = await body[Symbol.asyncIterator]().next(); return first.value; }",
      "async function start(body) { const chunks = body[Symbol.asyncIterator](); const { value, done } = await chunks.next(); return done ? null : value; }",
      "request.once('data', (chunk) => { answer(chunk); });",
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
    "import { spawn } from 'node:child_process'; import { once } from 'node:events'; const child = spawn('git'); child.once('error', fail); let output = ''; child.stdout.on('data', (chunk) => { output += chunk; }); child.on('exit', () => { clearTimeout(forced); }); child.on('close', () => answer(output));",
    "import { spawn } from 'node:child_process'; import { once } from 'node:events'; const child = spawn('git'); child.once('error', fail); let output = ''; child.stdout.on('data', (chunk) => { output += chunk; }); setImmediate(refreshMetrics);",
    "import { spawn } from 'node:child_process'; import { once } from 'node:events'; const child = spawn('git'); child.once('error', fail); let output = ''; child.stdout.on('data', (chunk) => { output += chunk; }); child.on('exit', () => { stopped = true; });",
    "import { spawn } from 'node:child_process'; import { once } from 'node:events'; const child = spawn('git'); child.once('error', fail); let output = ''; child.stdout.on('data', (chunk) => { output += chunk; }); async function run() { await once(child, 'close'); return output; }",
    SPAWN +
      ' const child = spawn("git"); child.once("error", fail); child.stdout.on("data", keep);',
    SPAWN +
      ' const child = spawn("git"); child.once("error", fail); child.on("exit", arm); child.on("close", read);',
    WORKER +
      ' const worker = new Worker(file); const forget = () => idle.delete(worker); worker.once("error", forget);',
    "import { spawn } from 'node:child_process'; import { once as ended } from 'node:events'; const child = spawn('git'); const closed = ended(child, 'close'); child.stdout.on('data', keep);",
    "import { spawn } from 'node:child_process'; const child = spawn('git'); child.stdout?.on('data', keep); child.once('error', fail);",
    "socket.on('message', (data) => { const parsed = Schema.safeParse(data); });",
    "socket.on('message', (data) => { try { Schema.parse(data); } catch (error) { fail(error); } });",
    "setImmediate(next);",
  ],
  invalid: {
    errorFirst: [
      SPAWN + ' const child = spawn("git"); child.stdin.end(text); child.once("error", fail);',
      SPAWN + ' const { stdout } = spawn("git"); stdout.on("data", keep);',
      SPAWN + ' const once = remember; const child = spawn("git"); once(child); child.unref();',
      SPAWN + ' const child = spawn("git"); child.stdout?.on("data", keep); child.unref();',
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
      "import { spawn } from 'node:child_process'; import { once } from 'node:events'; const child = spawn('git'); child.once('error', fail); let output = ''; child.stdout.on('data', (chunk) => { output += chunk; }); setImmediate(() => answer(output));",
      "import { spawn } from 'node:child_process'; import { once } from 'node:events'; const child = spawn('git'); child.once('error', fail); let output = ''; child.stdout.on('data', (chunk) => { output += chunk; }); process.nextTick(() => answer(output));",
      "import { spawn } from 'node:child_process'; import { once } from 'node:events'; const child = spawn('git'); child.once('error', fail); let output = ''; child.stdout.on('data', (chunk) => { output += chunk; }); setTimeout(() => answer(output), 0);",
      "import { spawn } from 'node:child_process'; import { once } from 'node:events'; const child = spawn('git'); child.once('error', fail); let output = ''; child.stdout.on('data', (chunk) => { output += chunk; }); child.on('exit', () => answer(output));",
      "import { spawn } from 'node:child_process'; import { once } from 'node:events'; const child = spawn('git'); child.once('error', fail); let output = ''; child.stdout.on('data', (chunk) => { output += chunk; }); child.on('exit', () => answer(output)); child.on('close', cleanup);",
      "import { spawn } from 'node:child_process'; import { once } from 'node:events'; const child = spawn('git'); child.once('error', fail); let output = ''; child.stdout.on('data', (chunk) => { output += chunk; }); child.on('exit', () => answer(output)); server.on('close', stop);",
      "import { spawn } from 'node:child_process'; import { once } from 'node:events'; const child = spawn('git'); child.once('error', fail); let output = ''; child.stdout.on('data', (chunk) => { output += chunk; }); const finish = () => { answer(output); }; child.once('exit', finish);",
      "import { spawn } from 'node:child_process'; import { once } from 'node:events'; const child = spawn('git'); child.once('error', fail); let output = ''; child.stdout.on('data', (chunk) => { output += chunk; }); async function run() { await once(child, 'exit'); return output; }",
      "class Run { run() { this.child.stdout.on('data', (chunk) => { this.out.add(chunk); }); this.child.on('exit', () => { this.ended(); }); } ended() { setImmediate(() => { this.answer(); }); } answer() { settle(this.out.text()); } }",
    ],
  },
});

checkRule("scan-in-loop", scanInLoopRule, {
  valid: [
    "for (const name of names) if (text.includes(name)) use(name);",
    "const kinds = ['a', 'b']; for (const name of names) if (kinds.includes(name)) use(name);",
    "function has(rows: ReadonlyArray<string>, name: string) { return rows.includes(name); } has(all, 'a');",
    "const byId = new Map(rows.map((row) => [row.id, row])); for (const id of ids) use(byId.get(id));",
    "for (const thread of threads) use(thread.replies.find((reply) => reply.id === thread.top));",
    "for (const name of names) if (KINDS.some((kind) => kind === name)) use(name);",
    "const first = rows.find((row) => row.id === id);",
    "for (const id of ids) use(rows.filter((row) => row.state === 'ready'));",
  ],
  invalid: {
    scan: [
      "function rowOf(id) { for (const row of rows) { if (row.id === id) return row; } return null; } const found = ids.map(rowOf);",
      "function left(wanted: ReadonlyArray<string>, held: ReadonlyArray<string>) { return wanted.filter((each) => !held.includes(each)); }",
      "const held = Object.keys(row); for (const name of names) if (held.indexOf(name) === -1) use(name);",
      "interface Input { readonly held: string[] } for (const name of names) use(input.held.includes(name));",
      "const isListed = (name) => records.some((record) => record.key === name); const left = entries.filter((entry) => !isListed(entry.name));",
      "function find(rows, id) { return rows.find((row) => row.id === id); } for (const id of ids) use(find(all, id));",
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
    "let kept: Promise<Page> | undefined; const read = () => (kept ??= load().finally(() => { kept = undefined; }));",
    "let page: Page | undefined; const read = async () => (page ??= await load());",
    "const pages = new Map(); const read = (at) => { pages.set(at, drawn(at)); };",
    "let kept: Promise<Page> | undefined; const read = async () => { kept ??= load(); try { return await kept; } catch (error) { kept = undefined; throw error; } };",
    "let page: string | undefined; const read = () => (page ??= draw());",
    "let kept: Promise<Page> | undefined; const read = () => (kept ??= load().catch(forget));",
    "let kept: Promise<Page> | undefined; const forget = () => { kept = undefined; };",
    "const pages = new Map<string, Promise<Page>>(); const read = (at) => { const started = load(at); pages.set(at, started); started.catch(() => pages.delete(at)); };",
    "let load: () => Promise<Page>; const use = (next) => { load = next; };",
  ],
  invalid: {
    forever: [
      "let kept: Promise<Page> | undefined; const read = () => (kept ??= load().finally(recordDuration));",
      "let kept: Promise<Page> | undefined; const read = () => (kept ??= load().catch(report));",
      "async function load() { return 1; } const pages = new Map(); const read = (at) => { pages.set(at, load(at)); };",
      "let reader = null; const read = () => { if (reader === null) reader = import('./reader.ts'); return reader; };",
      "const state = {}; async function load() {} const read = () => (state.page ??= load());",
      "type Loading = Promise<Page>; let kept: Loading | undefined; const read = () => (kept ??= load());",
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

const FS = "import { rmSync } from 'node:fs'; ";

tester.run("no-await-before-rethrow with a cleanup of this repository", noAwaitBeforeRethrowRule, {
  valid: [
    "function drop(at) { try { rmSync(at); } catch (cause) { console.error(cause); } } try { run(); } catch (error) { drop(path); throw error; }",
    "const note = (cause) => { console.error(cause); }; try { run(); } catch (error) { note(error); clearTimeout(timer); throw error; }",
    "import { logFailure } from '../../core/kernel/failure-log.ts'; try { run(); } catch (error) { logFailure('unrun', {}, error); throw error; }",
    "const stop = async () => { await server.close(); }; try { run(); } catch (error) { void stop(); throw error; }",
    "try { run(); } finally { clearTimeout(timer); controller.abort(); }",
    "function drop(at) { try { rmSync(at); } catch (cause) { console.error(cause); } } try { run(); } finally { drop(path); }",
    "run().finally(() => clearTimeout(timer));",
    "import { removeFolder } from '../../../tools/remove-folder.ts'; try { run(); } finally { removeFolder(path); }",
    "run().catch((error) => { if (path) { try { rmSync(path); } catch (cause) { console.error(cause); } } throw error; });",
    "try { run(); } catch (error) { clearTimeout(timer); throw new Error('unrun', { cause: error }); }",
  ].map((code) => ({ code: FS + code, filename, options: [HELPERS] })),
  invalid: [
    [
      "callBeforeRethrow",
      "function drop(at) { rmSync(at); } try { run(); } catch (error) { drop(path); throw error; }",
    ],
    [
      "callBeforeRethrow",
      "const all = (paths) => { for (const at of paths) drop(at); }; const drop = (at) => rmSync(at); try { run(); } catch (error) { all(paths); throw error; }",
    ],
    [
      "callBeforeRethrow",
      "import { removeAll } from './remove.ts'; try { run(); } catch (error) { removeAll(folder); throw error; }",
    ],
    [
      "callBeforeRethrow",
      "const remove = rmSync; try { run(); } catch (error) { remove(path); throw error; }",
    ],
    ["callBeforeRethrow", "run().catch((error) => { rmSync(path); throw error; });"],
    ["callInFinally", "try { run(); } finally { rmSync(path); }"],
    [
      "callInFinally",
      "import { buildApp } from '../../../tools/sample-instance/scratch.ts'; try { run(); } finally { buildApp(root); }",
    ],
    [
      "callInFinally",
      "import { buildApp as rebuild } from '../../../tools/sample-instance/scratch.ts'; run().finally(() => rebuild(root));",
    ],
    ["callBeforeRethrow", "run().catch((error) => { if (path) rmSync(path); throw error; });"],
    [
      "callBeforeRethrow",
      "run().catch((error) => { for (const at of paths) { rmSync(at); } throw error; });",
    ],
    [
      "callBeforeRethrow",
      "try { run(); } catch (error) { rmSync(path); throw new Error('unrun', { cause: error }); }",
    ],
    [
      "callBeforeRethrow",
      "run().catch((error) => { rmSync(path); throw new Error('unrun', { cause: error }); });",
    ],
    [
      "callInFinally",
      "const drop = () => { paths.forEach((at) => rmSync(at)); }; try { run(); } finally { drop(); }",
    ],
    ["callInFinally", "run().finally(() => rmSync(path));"],
  ].map(([messageId = "", code = ""]) => ({
    code: FS + code,
    filename,
    options: [HELPERS],
    errors: [{ messageId }],
  })),
});
