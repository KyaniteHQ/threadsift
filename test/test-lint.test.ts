import { join } from "node:path";

import { RuleTester } from "oxlint/plugins-dev";
import { it } from "vitest";

import { testCleanupRule } from "../tools/oxlint/threadsift/rules/test-cleanup.ts";
import { testClockRule } from "../tools/oxlint/threadsift/rules/test-clock.ts";
import { testProofRule } from "../tools/oxlint/threadsift/rules/test-proof.ts";
import { testWaitRule } from "../tools/oxlint/threadsift/rules/test-wait.ts";
import { REPOSITORY_ROOT } from "../tools/oxlint/threadsift/shared/bindings.ts";

RuleTester.describe = (_name, run) => {
  run();
};
RuleTester.it = (name, run) => {
  it(name, run);
};

const tester = new RuleTester({
  languageOptions: { sourceType: "module", parserOptions: { lang: "ts" } },
});

const inTest = join(REPOSITORY_ROOT, "test/any.test.ts");

tester.run("test-cleanup", testCleanupRule, {
  valid: [
    {
      code: 'it("reads", () => { const db = new DatabaseSync(file); try { db.exec(sql); } catch (error) { db.close(); throw error; } db.close(); });',
      filename: inTest,
    },
    {
      code: 'it("warns", (t) => { process.on("warning", seen); t.onTestFinished(() => { process.off("warning", seen); }); run(); });',
      filename: inTest,
    },
    {
      code: "async function open() { await using cleanup = new AsyncDisposableStack(); const app = cleanup.use(await start()); await app.setUp(); cleanup.move(); return app; }",
      filename: inTest,
    },
    { code: "async function open() { const app = await start(); return app; }", filename: inTest },
    {
      code: 'it("reads", () => { using db = new DatabaseSync(file); db.exec("select 1"); });',
      filename: inTest,
    },
    {
      code: 'it("reads", () => { const db = new DatabaseSync(file); try { db.exec("select 1"); } finally { db.close(); } });',
      filename: inTest,
    },
    {
      code: 'process.on("warning", seen); try { run(); } finally { process.off("warning", seen); }',
      filename: inTest,
    },
    {
      code: "const server = createServer(); await new Promise((done) => server.close(done));",
      filename: inTest,
    },
    {
      code: "const ended = await Promise.allSettled(ids.map((id) => files.delete(id)));",
      filename: inTest,
    },
  ],
  invalid: [
    {
      code: 'it("reads", () => { const db = new DatabaseSync(file); try { db.exec(sql); db.close(); } catch (error) { report(error); } });',
      filename: inTest,
      errors: [{ messageId: "onlyOnSuccess" }],
    },
    {
      code: 'process.on("warning", second); process.on("warning", seen); try { run(); } finally { process.off("warning", seen); }',
      filename: inTest,
      errors: [{ messageId: "listener" }],
    },
    {
      code: 'process.on("exit", seen); run(); process.off("exit", seen);',
      filename: inTest,
      errors: [{ messageId: "listener" }],
    },
    {
      code: 'it("reads", () => { const db = new DatabaseSync(file); try { db.exec(sql); } catch (error) { throw wrap(error); } db.close(); });',
      filename: inTest,
      errors: [{ messageId: "onlyOnSuccess" }],
    },
    {
      code: 'it("reads", () => { const db = new DatabaseSync(file); try { db.exec(sql); } finally { clock.restore(); } db.close(); });',
      filename: inTest,
      errors: [{ messageId: "onlyOnSuccess" }],
    },
    {
      code: "async function open() { const mail = await startMailbox(); await mail.fill(); return mail; }",
      filename: inTest,
      errors: [{ messageId: "handedOut" }],
    },
    {
      code: 'it("reads", () => { const db = new DatabaseSync(file); db.exec("select 1"); db.close(); });',
      filename: inTest,
      errors: [{ messageId: "onlyOnSuccess" }],
    },
    {
      code: 'process.on("unhandledRejection", seen); run();',
      filename: inTest,
      errors: [{ messageId: "listener" }],
    },
    {
      code: "const server = createServer(); server.close();",
      filename: inTest,
      errors: [{ messageId: "server" }],
    },
    {
      code: "await Promise.all(screens.map((screen) => screen.close()));",
      filename: inTest,
      errors: [{ messageId: "firstFailure" }],
    },
  ],
});

tester.run("test-clock", testClockRule, {
  valid: [
    { code: "const name = `item-${crypto.randomUUID()}`;", filename: inTest },
    { code: 'it("waits", () => { const before = Date.now(); run(before); });', filename: inTest },
    { code: "class Clock { now = Date.now(); }", filename: inTest },
    { code: "const started = () => Date.now();", filename: inTest },
    {
      code: 'it("waits", () => { const from = Date.now(); run(); expect(Date.now() - from).toBeGreaterThanOrEqual(50); });',
      filename: inTest,
    },
    { code: 'it("prints", () => { report(`ended after ${Date.now()} ms`); });', filename: inTest },
  ],
  invalid: [
    {
      code: 'it("saves", () => { const slug = `note-${Date.now()}`; save(slug); });',
      filename: inTest,
      errors: [{ messageId: "id" }],
    },
    {
      code: 'describe("a lease", () => { const until = Date.now() + 1000; });',
      filename: inTest,
      errors: [{ messageId: "loaded" }],
    },
    {
      code: 'it("ends", () => { const from = performance.now(); run(); assert.ok(performance.now() - from < 200); });',
      filename: inTest,
      errors: [{ messageId: "elapsed" }],
    },
  ],
});

tester.run("test-proof", testProofRule, {
  valid: [
    { code: "assert.ok(width === 390 || width === 768);", filename: inTest },
    {
      code: "const allowed = (answer) => { assert.equal(answer.status, 200); };\nasync function read(path) { const response = await fetch(path); allowed(response); return response.json(); }",
      filename: inTest,
    },
    {
      code: "function flow(page) { expect(count()).toBe(2); expect(count()).toBeLessThan(3); }",
      filename: inTest,
    },
    { code: "await assert.rejects(run(), /gone/u);", filename: inTest },
    { code: "assert.equal(answer.status, 404);", filename: inTest },
    {
      code: "function flow(page) { expect(count()).toBeGreaterThan(0); expect(count()).toBeLessThan(3); }",
      filename: inTest,
    },
    {
      code: 'const name = found?.name ?? "none"; const total = () => { if (row === undefined) throw new Error("no row"); return row.n; };',
      filename: inTest,
    },
    {
      code: "async function read(path) { const response = await fetch(path); assert.equal(response.status, 200); return response.json(); }",
      filename: inTest,
    },
  ],
  invalid: [
    {
      code: "async function read(path) { const response = await fetch(path); assert.ok(response); return response.json(); }",
      filename: inTest,
      errors: [{ messageId: "unreadStatus" }],
    },
    {
      code: "async function read(path) { const response = await fetch(path); report(response.status); return response.json(); }",
      filename: inTest,
      errors: [{ messageId: "unreadStatus" }],
    },
    {
      code: 'it("asks", () => { expect(asked()).toBeDefined(); expect(asked()).toBeLessThanOrEqual(2); });',
      filename: inTest,
      errors: [{ messageId: "onlyAtMost" }],
    },
    {
      code: 'it("asks", () => { expect(asked()).toBeGreaterThanOrEqual(0); expect(asked()).toBeLessThanOrEqual(2); });',
      filename: inTest,
      errors: [{ messageId: "onlyAtMost" }],
    },
    {
      code: 'assert.throws(() => parse(""));',
      filename: inTest,
      errors: [{ messageId: "anyError" }],
    },
    { code: 'it.skip("saves", run);', filename: inTest, errors: [{ messageId: "skipped" }] },
    {
      code: "assert.ok(answer.status === 401 || answer.status === 403);",
      filename: inTest,
      errors: [{ messageId: "eitherStatus" }],
    },
    {
      code: 'it("asks", () => { expect(asked()).toBeLessThanOrEqual(2); });',
      filename: inTest,
      errors: [{ messageId: "onlyAtMost" }],
    },
    {
      code: "const tagsOf = (row) => row?.tags ?? [];",
      filename: inTest,
      errors: [{ messageId: "absent" }],
    },
    {
      code: "async function read(path) { const response = await fetch(path); return response.json(); }",
      filename: inTest,
      errors: [{ messageId: "unreadStatus" }],
    },
  ],
});

tester.run("test-wait", testWaitRule, {
  valid: [
    {
      code: 'import { setTimeout as delay } from "node:timers/promises"; async function run() { const before = rows(); await delay(50); assert.deepEqual(rows(), before); }',
      filename: inTest,
    },
    {
      code: 'import { setTimeout as delay } from "node:timers/promises"; async function run() { assert.equal(asked.length, 1); await delay(50); assert.equal(asked.length, 1); }',
      filename: inTest,
    },
    {
      code: 'import { setTimeout as delay } from "node:timers/promises"; await delay(50); assert.equal(asked.length, 0);',
      filename: inTest,
    },
    {
      code: "async function until(read, end) { while (Date.now() < end) { if (await Promise.race([read(), expired])) return; await new Promise((done) => setTimeout(done, 10)); } }",
      filename: inTest,
    },
    {
      code: 'await until("due", () => { db.exec("update jobs set due = 0 where state = \'queued\'"); return done(); });',
      filename: inTest,
    },
    { code: "await inOrder(links, (link) => paste(link));", filename: inTest },
    {
      code: "for (let n = 0; n < 3 && !answer.ok; n += 1) { answer = await ask(); await pause(100); }",
      filename: inTest,
    },
  ],
  invalid: [
    {
      code: 'import { setTimeout as delay } from "node:timers/promises"; await delay(50); assert.equal(asked.length, 1);',
      filename: inTest,
      errors: [{ messageId: "sleep" }],
    },
    {
      code: 'import { setTimeout as delay } from "node:timers/promises"; async function run() { await delay(50); assert.deepEqual(rows(), expected); }',
      filename: inTest,
      errors: [{ messageId: "sleep" }],
    },
    {
      code: "await new Promise((done) => setTimeout(done, 50)); await close();",
      filename: inTest,
      errors: [{ messageId: "sleep" }],
    },
    {
      code: "await page.waitForTimeout(300); await page.reload();",
      filename: inTest,
      errors: [{ messageId: "sleep" }],
    },
    {
      code: "async function settled(read, end) { while (Date.now() < end) { if (await read()) return; await new Promise((done) => setTimeout(done, 10)); } }",
      filename: inTest,
      errors: [{ messageId: "unbounded" }],
    },
    {
      code: 'await expect.poll(() => { db.exec("update tokens set used = 0 where id = 1"); return rows(); }).toBe(1);',
      filename: inTest,
      errors: [{ messageId: "writes" }],
    },
    {
      code: 'const saveAndWait = async (url) => { const { id } = await send("POST", url); await settledItem(id); };\nawait Promise.all(links.map((link) => saveAndWait(link)));',
      filename: inTest,
      errors: [{ messageId: "together" }],
    },
    {
      code: "let answer = await ask(); for (let n = 0; n < 3 && !answer.ok; n += 1) { answer = await ask(); }",
      filename: inTest,
      errors: [{ messageId: "retry" }],
    },
  ],
});
