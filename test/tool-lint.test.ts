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
const PAUSE = 'import { setTimeout as pause } from "node:timers/promises";\n';

tester.run("tool-deadlines", toolDeadlinesRule, {
  valid: [
    valid("await fetch(url, { signal: AbortSignal.timeout(5000) });"),
    valid("const init = { method, signal }; await fetch(url, init);"),
    valid("const answer = await route.fetch();"),
    valid(`${SPAWN}spawn("git", ["gc"], { timeout: 1000 });`),
    valid(`${SPAWN}const child = spawn("git"); setTimeout(() => child.kill("SIGKILL"), 1000);`),
    valid('child.kill("SIGTERM"); setTimeout(() => child.kill("SIGKILL"), 1000);'),
    valid("const context = await browser.newContext(); setTimeout(() => context.close(), 1000);"),
    valid(
      `${PAUSE}async function poll(deadline) { if (Date.now() > deadline) return; await pause(POLL_MS); return poll(deadline); }`,
    ),
    valid(
      `${PAUSE}async function poll(tries) { await pause(POLL_MS); return poll(tries + STEP); }`,
    ),
  ],
  invalid: [
    invalid("request", "await fetch(url);"),
    invalid("request", 'await fetch(url, { method: "DELETE" });'),
    invalid("child", `${SPAWN}spawn("vite", ["build"], { signal });`),
    invalid("stop", 'process.kill(-group, "SIGTERM");'),
    invalid("browser", "const context = await browser.newContext(); await context.newPage();"),
    invalid(
      "counted",
      `${PAUSE}async function ready(spent = 0) { if (spent > LIMIT) throw late; await pause(STEP * 2); return ready(spent + STEP); }`,
    ),
  ],
});

const HEARD = 'child.once("error", fail);';

tester.run("tool-cleanup", toolCleanupRule, {
  valid: [
    valid('const folder = mkdtempSync("a-"); process.once("SIGINT", clean);'),
    valid(
      'import { inScratch } from "./sample-instance/scratch.ts"; const folder = mkdtempSync("a-");',
    ),
    valid('const folder = held.own(mkdtempSync("a-"), "folder", remove);'),
    valid('export async function folder() { return await mkdtemp("a-"); }'),
    valid('function hashed() { const folder = mkdtempSync("a-"); rmSync(folder); }'),
    valid(
      `${SPAWN}export function started() { return spawn("vite", { detached: true }); } ${HEARD}`,
    ),
    valid(`${PAUSE}async function poll() { child.kill(); while (running()) { await pause(50); } }`),
    valid(`${PAUSE}async function warm() { open(); await pause(50); }`),
  ],
  invalid: [
    invalid("signal", 'const folder = await mkdtemp("a-");'),
    invalid("signal", 'const held = resources(); held.own(mkdtempSync("a-"), "folder", remove);'),
    invalid("signal", `${SPAWN}const child = spawn("vite", { detached: true }); ${HEARD}`),
    invalid("unheard", `${SPAWN}const child = spawn("vite"); child.stdout.pipe(log);`),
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
    valid("say(`${JSON.stringify({ width, before })}`);"),
    valid("const body = await response.json().catch(() => null);"),
    valid("async function read() { try { return await response.json(); } catch { return null; } }"),
    valid('const held = JSON.parse(readFileSync("a.json", "utf8"));'),
  ],
  invalid: [
    invalid("quoted", "throw new Error(`refused: ${answer.body.substring(0, 80)}`);"),
    invalid("quoted", "throw new Error(`refused: ${await response.text()}`);"),
    invalid("quoted", "const topic = await read(id); say(`Topic ${JSON.stringify(topic)}`);"),
    invalid("decoded", "const { id } = Schema.parse(await created.json());"),
    invalid("decoded", "const { id } = JSON.parse(reply.text);"),
    invalid("decoded", "try { const all = await listed.json(); } finally { close(); }"),
  ],
});

tester.run("tool-results", toolResultsRule, {
  valid: [
    valid("try { run(); } catch (error) { say(error); process.exitCode = 1; }"),
    valid("try { run(); } catch (error) { if (!known(error)) throw error; process.exit(2); }"),
    valid("function quiet() { try { return read(); } catch { return null; } }"),
    valid(
      'import { spawnSync } from "node:child_process"; import { stripVTControlCharacters } from "node:util"; const out = spawnSync("pnpm", ["ls"], { encoding: "utf8" }); SIZE.exec(stripVTControlCharacters(out.stdout));',
    ),
    valid(
      'import { execFileSync } from "node:child_process"; const out = execFileSync("git", ["log"], { encoding: "utf8" }); SIZE.exec(out);',
    ),
  ],
  invalid: [
    invalid("silent", "try { await publish(); } catch (error) { console.error(String(error)); }"),
    invalid(
      "coloured",
      'import { execFileSync } from "node:child_process"; const out = execFileSync("npx", ["knip"], { encoding: "utf8" }); out.match(UNUSED);',
    ),
  ],
});

tester.run("loopback-server", loopbackServerRule, {
  valid: [
    valid('spawn(node, [entry], { env: { PORT: "0", HOST: "127.0.0.1" } });'),
    valid("spawn(node, [entry], { env: { DATA_DIR: folder } });"),
    valid('const read = readEnvironment({ PORT: "0" });'),
  ],
  invalid: [
    invalid("open", 'const child = fork(entry, { env: { ...process.env, PORT: "8080" } });'),
  ],
});
