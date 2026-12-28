import { join } from "node:path";

import { RuleTester } from "oxlint/plugins-dev";
import { it } from "vitest";

import { loopbackServerRule } from "../tools/oxlint/threadsift/rules/loopback-server.ts";
import { toolAnswerTextRule } from "../tools/oxlint/threadsift/rules/tool-answer-text.ts";
import { toolCleanupRule } from "../tools/oxlint/threadsift/rules/tool-cleanup.ts";
import { toolDeadlinesRule } from "../tools/oxlint/threadsift/rules/tool-deadlines.ts";
import { toolResultsRule } from "../tools/oxlint/threadsift/rules/tool-results.ts";
import { REPOSITORY_ROOT } from "../tools/oxlint/threadsift/shared/bindings.ts";

RuleTester.describe = (_name, run) => {
  run();
};
RuleTester.it = (name, run) => {
  it(name, run);
};

const filename = join(REPOSITORY_ROOT, "tools/example.ts");
const tester = new RuleTester({
  languageOptions: { sourceType: "module", parserOptions: { lang: "ts" } },
});

const valid = (code: string) => ({ code, filename });
const invalid = (messageId: string, code: string) => ({ code, filename, errors: [{ messageId }] });

const SPAWN = 'import { spawn } from "node:child_process";\n';
const SPAWN_SYNC = 'import { execFileSync } from "node:child_process";\n';
const RACE =
  "const inTime = (work) => Promise.race([work(), new Promise((_done, reject) => { setTimeout(() => reject(late), 5000); })]);";
const OWN_PAUSE = 'import { pause as rest } from "../src/core/contract/pause.ts";\n';
const PAUSE = 'import { setTimeout as pause } from "node:timers/promises";\n';

tester.run("tool-deadlines", toolDeadlinesRule, {
  valid: [
    valid("await fetch(url, { signal: AbortSignal.timeout(5000) });"),
    valid("const init = { method, signal }; await fetch(url, init);"),
    valid("const answer = await route.fetch();"),
    valid(`${SPAWN}spawn("git", ["gc"], { timeout: 1000 });`),
    valid(`${SPAWN}const child = spawn("git"); setTimeout(() => child.kill("SIGKILL"), 1000);`),
    valid('child.kill("SIGTERM"); setTimeout(() => child.kill("SIGKILL"), 1000);'),
    valid(
      `${RACE} const context = await inTime(() => browser.newContext()); setTimeout(() => context.close(), 1000);`,
    ),
    valid("setTimeout(() => browser.close(), 1000); const context = await browser.newContext();"),
    valid(
      'import { byDeadline } from "./sample-instance/rig.ts"; await byDeadline(async () => { const context = await browser.newContext(); await draw(context); });',
    ),
    valid(
      `${SPAWN}const one = spawn("git"); const two = spawn("vite"); setTimeout(() => { one.kill("SIGKILL"); process.kill(two.pid, "SIGKILL"); }, 1000);`,
    ),
    valid(`${PAUSE}while (queue.length > 0) { await run(queue.shift()); await pause(100); }`),
    valid(
      `${PAUSE}const isLate = () => Date.now() > deadline; while (!(await isUp())) { if (isLate()) throw late; await pause(500); }`,
    ),
    valid(
      `${PAUSE}async function poll(deadline) { if (Date.now() > deadline) return; await pause(POLL_MS); return poll(deadline); }`,
    ),
    valid(
      `${PAUSE}async function poll(tries) { if (tries > MOST) return; await pause(POLL_MS); return poll(tries + 1); }`,
    ),
    valid(`${PAUSE}while (Date.now() < deadline) { await pause(500); }`),
    valid(`${PAUSE}for (let tried = 0; tried < TRIES; tried += 1) { await pause(500); }`),
    valid(
      `${PAUSE}let waited = 0; while (waited < LIMIT) { await probe(); await pause(250); waited += 250; }`,
    ),
    valid(
      "const ending = new AbortController(); setTimeout(() => ending.abort(), 5000); await fetch(url, { signal: ending.signal });",
    ),
    valid("async function ask(signal) { return fetch(url, { signal }); }"),
    valid(
      `${SPAWN_SYNC}const options = { cwd: root, timeout: 1000 }; execFileSync("git", ["gc"], options);`,
    ),
    valid("child.kill();"),
    valid(`${OWN_PAUSE}while (Date.now() < deadline) { await rest(500); }`),
    valid(
      "const draw = async () => { const page = await browser.newPage(); await page.evaluate(measure); }; const browser = await chromium.launch(); const late = setTimeout(() => browser.close(), 1000); await draw(); clearTimeout(late);",
    ),
    valid(
      "const page = await context.newPage(); async function sheet(context: BrowserContext) { await context.newPage(); }",
    ),
  ],
  invalid: [
    invalid("request", "await fetch(url);"),
    invalid("endless", `${OWN_PAUSE}while (!(await isUp())) await rest(400);`),
    invalid(
      "browser",
      "const browser = await chromium.launch(); export async function count() { const page = await browser.newPage(); return page.evaluate(measure); } const late = setTimeout(() => browser.close(), 1000); await draw(); clearTimeout(late);",
    ),
    invalid("request", 'await fetch(url, { method: "DELETE" });'),
    invalid("child", `${SPAWN}spawn("vite", ["build"], { signal });`),
    invalid("stop", 'process.kill(-group, "SIGTERM");'),
    invalid("browser", "const context = await browser.newContext(); await context.newPage();"),
    invalid("request", "await fetch(url, { signal: undefined });"),
    invalid("request", "const init = { method }; await globalThis.fetch(url, { ...init });"),
    invalid(
      "request",
      "const ending = new AbortController(); await fetch(url, { signal: ending.signal });",
    ),
    invalid(
      "request",
      "const ending = new AbortController(); setTimeout(() => other.abort(), 5); await fetch(url, { signal: AbortSignal.any([ending.signal]) });",
    ),
    invalid(
      "request",
      'import * as http from "node:http"; http.get(url, { timeoutMs: 5 }, (answer) => read(answer));',
    ),
    invalid("child", `${SPAWN_SYNC}execFileSync("git", ["fetch"], { cwd: root });`),
    invalid("child", `${SPAWN_SYNC}execFileSync("git", ["fetch"], { timeout: 0 });`),
    invalid(
      "child",
      'import * as child from "node:child_process"; child.spawnSync("magick", [png]);',
    ),
    invalid(
      "child",
      'import { execFile } from "node:child_process"; const run = promisify(execFile); await run("gh", ["run", "watch"]);',
    ),
    invalid(
      "child",
      `${SPAWN}const child = spawn("vite"); setTimeout(() => other.kill("SIGKILL"), 5);`,
    ),
    invalid("child", `${SPAWN}const child = spawn("vite"); setTimeout(() => say("slow"), 5);`),
    invalid("stop", 'child.kill(); await once(child, "exit");'),
    invalid("stop", 'const signal = "SIGKILL"; child.kill("SIGTERM");'),
    invalid(
      "browser",
      "const context = await browser.newContext(); setTimeout(() => say('slow'), 1000);",
    ),
    invalid("request", "await fetch(url, { signal: new AbortController().signal });"),
    invalid("request", "const { signal } = new AbortController(); await fetch(url, { signal });"),
    invalid(
      "request",
      "async function one() { const ending = new AbortController(); setTimeout(() => ending.abort(), 5); } async function two() { const ending = new AbortController(); await fetch(url, { signal: ending.signal }); }",
    ),
    invalid(
      "child",
      `${SPAWN}const one = spawn("git"); const two = spawn("vite"); setTimeout(() => process.kill(one.pid, "SIGKILL"), 5);`,
    ),
    invalid(
      "stop",
      'one.kill("SIGTERM"); two.kill("SIGTERM"); setTimeout(() => one.kill("SIGKILL"), 5);',
    ),
    invalid(
      "late",
      "const context = await browser.newContext(); setTimeout(() => context.close(), 1000);",
    ),
    invalid(
      "browser",
      "setTimeout(() => browser.close(), 5); const one = await other.newContext(); const two = await browser.newContext();",
    ),
    invalid(
      "browser",
      `${RACE} const context = await inTime(() => browser.newContext()); const page = await context.newPage(); await page.evaluate(measure);`,
    ),
    invalid("endless", `${PAUSE}while (queue.length > 0) { await pause(100); }`),
    invalid("endless", `${PAUSE}do { await pause(100); } while (server.connections > 0);`),
    invalid(
      "endless",
      `${PAUSE}while (!(await isUp())) { say(Date.now()); if (Date.now() > next) say("slow"); await pause(100); }`,
    ),
    invalid("browser", "const seen = await chromium.launch(); const page = await seen.newPage();"),
    invalid("browser", "async function draw(from: Browser) { return from.newPage(); }"),
    invalid(
      "endless",
      "const sleep = (ms) => new Promise((done) => setTimeout(done, ms)); while (!(await isUp())) { await sleep(500); }",
    ),
    invalid(
      "endless",
      `${PAUSE}const settled = async () => { if (await isUp()) return; await pause(500); await settled(); };`,
    ),
  ],
});

const HEARD = 'child.once("error", fail);';

tester.run("tool-cleanup", toolCleanupRule, {
  valid: [
    valid('const folder = mkdtempSync("a-"); process.once("SIGINT", clean);'),
    valid(
      'import { inScratch } from "./sample-instance/scratch.ts"; await inScratch("a-", async () => { const folder = await mkdtemp("b-"); });',
    ),
    valid('const folder = held.own(mkdtempSync("a-"), "folder", remove);'),
    valid('await mkdir(join(root, "dist"));'),
    valid(`${PAUSE}async function seen() { process.kill(pid, 0); await pause(50); }`),
    valid('export async function folder() { return await mkdtemp("a-"); }'),
    valid('function hashed() { const folder = mkdtempSync("a-"); rmSync(folder); }'),
    valid(
      `${SPAWN}export function started() { const child = spawn("vite"); ${HEARD} return child; }`,
    ),
    valid(`${PAUSE}async function poll() { child.kill(); while (running()) { await pause(50); } }`),
    valid(`${PAUSE}async function warm() { open(); await pause(50); }`),
    valid(
      `${SPAWN}const watch = (running) => { running.on("error", fail); }; const child = spawn("vite"); watch(child);`,
    ),
    valid(
      'function hashed() { const folder = mkdtempSync("a-"); const path = join(folder, "b"); try { fill(path); } finally { rmSync(folder); } }',
    ),
    valid(
      "const file = await open(path); try { await read(file); } finally { await file.close(); }",
    ),
    valid(
      'const chrome = held.own(await launch(), "Chrome", end); await visit(chrome); await chrome.close();',
    ),
    valid(`${SPAWN}let child; child = spawn("vite"); child.on("exit", end).on("error", fail);`),
  ],
  invalid: [
    invalid("signal", 'const folder = await mkdtemp("a-");'),
    invalid(
      "setUp",
      'function hashed() { const folder = mkdtempSync("a-"); fill(folder); try { return read(folder); } finally { rmSync(folder); } }',
    ),
    invalid(
      "setUp",
      'function hashed() { const folder = mkdtempSync("a-"); fill(folder); rmSync(folder); }',
    ),
    invalid(
      "setUp",
      "const file = await open(path); const { size } = await file.stat(); try { await read(file, size); } finally { await file.close(); }",
    ),
    invalid(
      "setUp",
      "async function run() { const server = new Preview(); await server.warm(); try { await visit(); } finally { await stopServer(server); } }",
    ),
    invalid("signal", 'const held = resources(); held.own(mkdtempSync("a-"), "folder", remove);'),
    invalid("signal", `${SPAWN}const child = spawn("vite", { detached: true }); ${HEARD}`),
    invalid("unheard", `${SPAWN}const child = spawn("vite"); child.stdout.pipe(log);`),
    invalid(
      "unheard",
      `${SPAWN}function one() { const child = spawn("git"); ${HEARD} } function two() { const child = spawn("git"); }`,
    ),
    invalid("unheard", `${SPAWN}const child = spawn("vite"); child.stdin.on("error", fail);`),
    invalid(
      "unheard",
      `${SPAWN}const start = () => spawn("vite"); const child = start(); ${HEARD} const other = start();`,
    ),
    invalid("unheard", `${SPAWN}export function started() { return spawn("vite"); } ${HEARD}`),
    invalid(
      "signal",
      'import { inScratch } from "./sample-instance/scratch.ts"; const folder = mkdtempSync("a-");',
    ),
    invalid("signal", 'const SIGNALS = ["SIGINT"]; const folder = await mkdtemp("a-");'),
    invalid(
      "signal",
      'const path = join(tmpdir(), "a"); async function main() { await mkdir(path); }',
    ),
    invalid(
      "signal",
      'function newFolder() { return mkdtempSync("a-"); } const folder = newFolder();',
    ),
    invalid("unheard", `${SPAWN}const child = spawn("vite"); stream.on("error", fail);`),
    invalid(
      "unheard",
      'import * as run from "node:child_process"; import { once } from "node:events"; const child = run.spawn("vite"); await once(server, "listening");',
    ),
    invalid(
      "settled",
      `async function stop() { process.kill(pid); await new Promise((done) => setTimeout(done, 500)); }`,
    ),
    invalid(
      "settled",
      `${PAUSE}for (const child of children) { child.kill("SIGTERM"); await pause(500); }`,
    ),
    invalid(
      "settled",
      `${PAUSE}const end = () => { child.kill(); }; async function stop() { end(); await pause(500); rmSync(folder); }`,
    ),
  ],
});

tester.run("tool-answer-text", toolAnswerTextRule, {
  valid: [
    valid("throw new Error(`${path} answered ${String(response.status)}`);"),
    valid("say(`${String(answer.text.length)} characters`);"),
    valid("throw new Error(describeAnswer(answer)); console.error(answer.text.length);"),
    valid("throw new Error(tile.text); console.error(`${row.body}`);"),
    valid("return { status: answer.status, text: answer.text };"),
    valid(
      "function check(name, text) { if (text.length > 9) throw new Error(name); } check(answer.status, answer.text);",
    ),
    valid("say(`${JSON.stringify({ width, before })}`);"),
    valid("const body = await response.json().catch(() => null);"),
    valid("async function read() { try { return await response.json(); } catch { return null; } }"),
    valid('const held = JSON.parse(readFileSync("a.json", "utf8"));'),
    valid("const text = await answer.text(); throw new Error(describeAnswer(text));"),
    valid("const text = await answer.text(); await writeFile(path, text);"),
    valid("const Any = z.json();"),
  ],
  invalid: [
    invalid("quoted", "throw new Error(`refused: ${answer.body.substring(0, 80)}`);"),
    invalid("quoted", "throw new Error(`refused: ${await response.text()}`);"),
    invalid("quoted", "const topic = await read(id); say(`Topic ${JSON.stringify(topic)}`);"),
    invalid("decoded", "const { id } = Schema.parse(await created.json());"),
    invalid("decoded", "const { id } = JSON.parse(reply.text);"),
    invalid("decoded", "try { const all = await listed.json(); } finally { close(); }"),
    invalid("quoted", "const text = await answer.text(); throw new Error(text);"),
    invalid(
      "quoted",
      'const text = (await answer.text()).slice(0, 99); fail("no: " + String(text));',
    ),
    invalid(
      "quoted",
      'const body = await answer.text(); throw new Error(["no", body].join(": "));',
    ),
    invalid("quoted", "process.stderr.write(await answer.text());"),
    invalid("quoted", "console.error(answer.text);"),
    invalid("quoted", "throw new Error(answer.body);"),
    invalid("quoted", "const got = await attempted(call); throw new StoreError('no', got.text);"),
    invalid("quoted", "const { text } = await attempted(call); throw new Error(text);"),
    invalid("quoted", "const said = answer.text; process.stdout.write(said);"),
    invalid("quoted", "throw new Error(`refused: ${reply.body}`);"),
    invalid(
      "quoted",
      "const refuse = (why) => { throw new Error(why); }; refuse(response.body.trim());",
    ),
    invalid(
      "quoted",
      "const body = await answer.json().catch(() => null); console.log(JSON.stringify(body));",
    ),
    invalid("decoded", "const text = await answer.text(); const held = JSON.parse(text);"),
    invalid("decoded", "const read = () => answer.json();"),
    invalid("decoded", "answer.json().then((held) => keep(held));"),
    invalid("decoded", "try { await answer.json(); } catch (error) { console.error(error); }"),
  ],
});

tester.run("tool-results", toolResultsRule, {
  valid: [
    valid(
      'function seen(tag) { try { return call("gh", ["release", "view", tag]); } catch (error) { if (!isMissing(error)) throw error; return null; } }',
    ),
    valid(
      'function commitOf(name) { try { return git("rev-parse", name); } catch { return null; } }',
    ),
    valid(
      'import { spawnSync } from "node:child_process"; const seen = spawnSync("skopeo", ["inspect", image]); if (seen.status !== 0) throw new Error(String(seen.stderr));',
    ),
    valid("try { run(); } catch (error) { say(error); process.exitCode = 1; }"),
    valid("try { run(); } catch (error) { if (!known(error)) throw error; process.exit(2); }"),
    valid("function quiet() { try { return read(); } catch { return null; } }"),
    valid("main().catch((error) => { console.error(error); process.exitCode = 1; });"),
    valid('if (wrong.length > 0) { console.error("wrong"); process.exitCode = 1; }'),
    valid(
      "for (const line of wrong) console.error(line); process.exitCode = wrong.length > 0 ? 1 : 0;",
    ),
    valid(
      "const wrong = check(); const failed = wrong.length > 0; for (const line of wrong) console.error(line); if (failed) process.exit(1);",
    ),
    valid(
      "const stop = (error) => { console.error(error); process.exit(1); }; try { run(); } catch (error) { stop(error); }",
    ),
    valid(
      "try { run(); } catch (error) { process.exitCode = 2; console.error(error); process.exit(); }",
    ),
    valid(
      'import { spawnSync } from "node:child_process"; import { stripVTControlCharacters } from "node:util"; const out = spawnSync("pnpm", ["ls"], { encoding: "utf8" }); SIZE.exec(stripVTControlCharacters(out.stdout));',
    ),
    valid(
      'import { execFileSync } from "node:child_process"; const out = execFileSync("git", ["log"], { encoding: "utf8" }); SIZE.exec(out);',
    ),
  ],
  invalid: [
    invalid(
      "hidden",
      'function tagged(tag) { try { return git("ls-remote", "origin", tag) !== ""; } catch { return false; } }',
    ),
    invalid(
      "hidden",
      'function imageOf(tag) { try { return call("skopeo", ["inspect", tag]); } catch (error) { return ""; } }',
    ),
    invalid("hidden", 'const open = await run("gh", ["pr", "list"]).catch(() => []);'),
    invalid(
      "hidden",
      'import { spawnSync } from "node:child_process"; const isOut = (tag) => spawnSync("gh", ["release", "view", tag]).status === 0;',
    ),
    invalid("silent", "for (const line of wrong) process.stderr.write(line);"),
    invalid("silent", "main().catch(console.error);"),
    invalid("silent", "try { run(); } catch (error) { console.log(error); }"),
    invalid("silent", "try { run(); } catch (error) { console.error(error); process.exit(); }"),
    invalid(
      "silent",
      'if (!args) throw new Error("usage"); if (wrong.length > 0) console.error("wrong");',
    ),
    invalid(
      "silent",
      "if (missing.length > 0) process.exit(1); for (const line of wrong) console.warn(line);",
    ),
    invalid(
      "silent",
      "try { run(); } catch (error) { if (known(error)) { console.error(error); } else { throw error; } }",
    ),
    invalid(
      "silent",
      'function main() { if (wrong.length > 0) { console.error("wrong"); return; } publish(); } main();',
    ),
    invalid("silent", "try { await publish(); } catch (error) { console.error(String(error)); }"),
    invalid("silent", "try { await publish(); } catch (error) { say(error); process.exit(0); }"),
    invalid(
      "silent",
      "async function main() { try { await publish(); } catch (error) { console.error(error); } } await main();",
    ),
    invalid(
      "silent",
      "const main = async () => {}; main().catch((error) => { console.error(error); });",
    ),
    invalid(
      "silent",
      'const wrong = check(); if (wrong.length > 0) { process.stderr.write("wrong"); }',
    ),
    invalid(
      "coloured",
      'import { execSync } from "node:child_process"; const out = execSync("pnpm exec vitest list").toString(); if (out.includes("no tests")) stop();',
    ),
    invalid(
      "coloured",
      'import { spawnSync } from "node:child_process"; import { stripVTControlCharacters } from "node:util"; const out = spawnSync("node_modules/.bin/tsc", []); SIZE.test(out.stdout);',
    ),
    invalid(
      "coloured",
      'import { execFileSync } from "node:child_process"; const out = execFileSync("npx", ["knip"], { encoding: "utf8" }); out.match(UNUSED);',
    ),
  ],
});

tester.run("loopback-server", loopbackServerRule, {
  valid: [
    valid(
      "const { server, port } = await onFreePort(create); const seen = await ask(port); server.close(); say(seen);",
    ),
    valid(
      "async function run() { const { server, port } = await onFreePort(create); try { await ask(port); } finally { server.close(); } }",
    ),
    valid(
      "async function serve() { const { server, port } = await onFreePort(create); return { stop: () => server.close(), port }; }",
    ),
    valid('spawn(node, [entry], { env: { PORT: "0", HOST: "127.0.0.1" } });'),
    valid("spawn(node, [entry], { env: { DATA_DIR: folder } });"),
    valid('const read = readEnvironment({ PORT: "0" });'),
    valid('server.listen(0, "127.0.0.1", ready);'),
    valid('server.listen("/run/app.sock");'),
    valid("await vite.listen();"),
    valid("server.listen({ path: socket });"),
    valid("server.listen(0, host, ready);"),
    valid(`${SPAWN}spawn("vite", ["--host", "127.0.0.1"]);`),
    valid('server.listen("8080", "127.0.0.1");'),
    valid("server.listen(`${folder}/app.sock`);"),
    valid("const base = { HOST }; spawn(node, [entry], { env: { ...base, PORT: port } });"),
  ],
  invalid: [
    invalid(
      "handed",
      "const { port, server } = await onFreePort(create); await stopped(server.close()); start(port);",
    ),
    invalid(
      "handed",
      "const probe = open(); const chosen = probe.address().port; const url = `http://localhost:${chosen}`; probe.close(); start(url);",
    ),
    invalid(
      "handed",
      "const free = () => new Promise((resolve) => { const probe = open(); probe.once('listening', () => { const { port } = probe.address(); probe.close(() => resolve(port)); }); });",
    ),
    invalid(
      "handed",
      "async function free() { const probe = open(); try { return probe.address().port; } finally { probe.close(); } }",
    ),
    invalid("handed", 'import { getPortPromise } from "portfinder";'),
    invalid("open", 'const child = fork(entry, { env: { ...process.env, PORT: "8080" } });'),
    invalid("open", 'const env = { ...process.env, "PORT": port }; spawn(node, [entry], { env });'),
    invalid("open", 'spawn(node, [entry], { env: { PORT: "0", HOST: "0.0.0.0" } });'),
    invalid("open", "server.listen(0, () => ready());"),
    invalid("open", "server.listen(Number(port), () => ready());"),
    invalid(
      "open",
      'import { spawn } from "node:child_process"; spawn("vite", ["--host", "0.0.0.0"]);',
    ),
    invalid("open", "server.listen({ port: 0 });"),
    invalid("open", 'server.listen("8080");'),
    invalid("open", "server.listen(`${port}`);"),
    invalid("open", "createServer(answer).listen(0, ready);"),
    invalid("open", "const feed = new WebSocketServer({ port: 0 });"),
    invalid("open", 'server.listen({ port: 0, host: "::" });'),
    invalid("open", `${SPAWN}spawn("vite", ["--host"]);`),
    invalid("open", `${SPAWN}spawn("python3", ["-m", "http.server", "0"]);`),
    invalid("open", "server.listen(0, undefined, ready);"),
    invalid("open", "server.listen({ port: 0, host: undefined });"),
    invalid(
      "open",
      'import { createServer } from "node:http"; const server = createServer(answer); server.listen();',
    ),
    invalid("open", 'spawn(node, [entry], { env: { PORT: "0", HOST: undefined } });'),
    invalid("open", 'import { serve } from "@hono/node-server"; serve({ fetch, port: 0 });'),
    invalid("open", "const server = await createServer({ server: { host: true } });"),
  ],
});

const send = "const send = (url) => fetch(url, { signal: AbortSignal.timeout(5000) });\n";
const wait = 'import { setTimeout as pause } from "node:timers/promises";\n';
const unanswered = (code: string) => invalid("unretried", `${wait}${send}${code}`);
const retried = (code: string) => valid(`${wait}${send}${code}`);

tester.run("tool-deadlines on a retry of a request", toolDeadlinesRule, {
  valid: [
    retried(
      "const left = () => end - Date.now(); async function poll() { if (left() <= 0) return; await pause(500); return poll(); }",
    ),
    retried(
      "while (Date.now() < end) { try { const r = await send(url); if (r.ok) return r; } catch { console.warn(url); } await pause(500); }",
    ),
    retried(
      "while (Date.now() < end) { const r = await send(url).catch(() => undefined); if (r?.ok) return r; await pause(500); }",
    ),
    retried(
      "async function up() { try { return (await send(url)).ok; } catch { return false; } } while (!(await up())) { if (Date.now() > end) throw late; await pause(500); }",
    ),
    retried(
      "for (let page = 1; page <= 9; page += 1) { const r = await send(url); if (!r.ok) throw bad(r); const body = await r.json(); if (body.last) break; await pause(500); }",
    ),
    retried(
      "async function call() { const r = await send(url); if (r.ok) return r; throw bad(r); }",
    ),
    retried(
      "while (Date.now() < end) { try { const r = await send(url); if (r.ok) return r; } catch (error) { if (!(error instanceof TypeError)) throw error; } await pause(500); }",
    ),
    retried(
      "async function call() { if (Date.now() > end) throw late; try { const r = await send(url); if (r.ok) return r; } catch { return call(); } await pause(500); return call(); }",
    ),
  ],
  invalid: [
    unanswered(
      "while (Date.now() < end) { try { const r = await send(url); if (r.ok) return r; } catch (error) { console.warn(error); throw error; } await pause(500); }",
    ),
    unanswered(
      "while (Date.now() < end) { try { const r = await send(url); if (r.ok) return r; } catch { return undefined; } await pause(500); }",
    ),
    unanswered(
      "while (Date.now() < end) { try { const r = await send(url); if (r.ok) return r; } catch { break; } await pause(500); }",
    ),
    unanswered(
      "while (Date.now() < end) { const r = await send(url).catch((error) => { throw error; }); if (r.ok) return r; await pause(500); }",
    ),
    unanswered(
      "const rest = () => pause(500); while (Date.now() < end) { const r = await send(url); if (r.ok) return r; await rest(); }",
    ),
    unanswered(
      "async function call() { const r = await send(url); if (fromApp(r) || Date.now() >= end) return r; await pause(500); return call(); }",
    ),
    unanswered(
      "while (Date.now() < end) { const r = await send(url); if (r.status !== 503) return r; await pause(500); }",
    ),
    unanswered(
      "while (!(await send(url)).ok) { if (Date.now() > end) throw late; await pause(500); }",
    ),
    unanswered(
      "async function up() { return (await send(url)).ok; } while (!(await up())) { if (Date.now() > end) throw late; await pause(500); }",
    ),
    unanswered(
      "while (Date.now() < end) { const { status } = await send(url); if (status === 200) break; await pause(500); }",
    ),
    unanswered(
      "let r = await send(url); while (r.status === 429 && Date.now() < end) { await pause(500); r = await send(url); }",
    ),
    unanswered(
      "for (let left = 5; left > 0; left -= 1) { try { const r = await send(url); const done = isDone(r); if (done) return r; } finally { count(); } await pause(500); }",
    ),
  ],
});

const FS =
  'import { existsSync, readdirSync, statSync } from "node:fs";\nimport { access } from "node:fs/promises";\nimport { execFileSync, spawnSync } from "node:child_process";\n';
const BUILD_APP = `const build = () => execFileSync("pnpm", ["run", "build:web"], { timeout: 1000 });\n`;
const stale = (code: string) => invalid("stale", `${FS}${BUILD_APP}${code}`);
const built = (code: string) => valid(`${FS}${BUILD_APP}${code}`);

tester.run("tool-results on a build that an earlier result skips", toolResultsRule, {
  valid: [
    built("build();"),
    built('if (process.env["BUILD"] === "1") build();'),
    built('if (!existsSync("dist")) throw new Error("no"); build();'),
    built('if (existsSync("Containerfile.local")) { build(); } else { build(); }'),
    built(
      'const args = existsSync("token") ? ["--secret", "token"] : []; execFileSync("podman", ["build", ...args, "."], { timeout: 1000 });',
    ),
  ],
  invalid: [
    stale(
      'if (!existsSync("dist/web")) execFileSync("pnpm", ["run", "build:web"], { timeout: 1000 });',
    ),
    stale('if (!existsSync("dist")) { build(); }'),
    stale('if (!existsSync("dist")) build(); else console.log("pnpm run build:web");'),
    stale('const has = () => existsSync("dist/index.html"); has() || build();'),
    stale('function serve() { if (existsSync("dist")) return; build(); } serve();'),
    stale('if (readdirSync("dist").length === 0) build();'),
    stale('export async function serve() { await access("dist").catch(() => build()); }'),
    stale('export async function serve() { try { await access("dist"); } catch { build(); } }'),
    stale(
      'const found = statSync("dist", { throwIfNoEntry: false }); if (found === undefined) build();',
    ),
    stale(
      'const ready = existsSync("dist"); if (ready) { console.log("kept"); } else { spawnSync("vite", ["build"], { timeout: 1000 }); }',
    ),
    stale(
      'if (spawnSync("podman", ["image", "exists", tag], { timeout: 1000 }).status !== 0) execFileSync("podman", ["build", "-t", tag, "."], { timeout: 1000 });',
    ),
  ],
});
