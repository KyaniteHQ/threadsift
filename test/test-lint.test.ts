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
    {
      code: 'import { createServer } from "node:http"; import { once } from "node:events"; async function serve(run) { const server = createServer(); try { await run(); } finally { server.close(); await once(server, "close"); } }',
      filename: inTest,
    },
    {
      code: 'afterAll(async () => { const ended = await Promise.allSettled([first.close(), second.close()]); assert.deepEqual(ended.filter(({ status }) => status === "rejected"), []); });',
      filename: inTest,
    },
    {
      code: 'it("reads", async () => { const reader = await opened(); reader.end(); });',
      filename: inTest,
    },
    {
      code: 'it("asks", async () => { const answers = await Promise.all(paths.map((path) => send(path))); });',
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
      errors: [{ messageId: "ignored" }],
    },
    {
      code: "await Promise.all(screens.map((screen) => screen.close()));",
      filename: inTest,
      errors: [{ messageId: "firstFailure" }],
    },
    {
      code: 'import { createServer as plain } from "node:http"; const server = plain(); server.close();',
      filename: inTest,
      errors: [{ messageId: "ignored" }],
    },
    {
      code: 'import http from "node:http"; class Origin { server = http.createServer(); stop() { this.server.close(); } }',
      filename: inTest,
      errors: [{ messageId: "ignored" }],
    },
    {
      code: "let origin; beforeAll(async () => { origin = await listening(answer); }); afterAll(() => { origin.stop(); });",
      filename: inTest,
      errors: [{ messageId: "ignored" }],
    },
    {
      code: "async function read(tab) { try { await tab.read(); } finally { void tab.close().catch(() => null); } }",
      filename: inTest,
      errors: [{ messageId: "ignored" }],
    },
    {
      code: "afterAll(() => Promise.all([origin.stop(), app.close()]));",
      filename: inTest,
      errors: [{ messageId: "firstFailure" }],
    },
    {
      code: 'it("reads", async () => { try { await run(); } finally { await Promise.all(made.map(removeOne)); } });',
      filename: inTest,
      errors: [{ messageId: "firstFailure" }],
    },
    {
      code: 'function log(file) { const db = new DatabaseSync(file); db.exec("pragma busy_timeout = 1"); return db; }',
      filename: inTest,
      errors: [{ messageId: "handedOut" }],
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
    {
      code: 'it("saves", () => { const savedAt = new Date().toISOString(); store({ savedAt, seenAt: Date.now() }); });',
      filename: inTest,
    },
    {
      code: 'it("orders", () => { const now = Date.now(); const earlier = now - 5000; assert.ok(earlier < now); });',
      filename: inTest,
    },
    {
      code: "it('waits', () => { const due = `state = 'queued' and next_attempt_at <= ${Date.now()}`; read(due); });",
      filename: inTest,
    },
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
    {
      code: 'it("saves", () => { const at = Date.now(); save("page-" + at); });',
      filename: inTest,
      errors: [{ messageId: "id" }],
    },
    {
      code: "function item() { const id = Date.now(); return { id }; }",
      filename: inTest,
      errors: [{ messageId: "id" }],
    },
    {
      code: "function folder(base) { return `${base}/${new Date().getTime()}`; }",
      filename: inTest,
      errors: [{ messageId: "id" }],
    },
    {
      code: 'it("is due", () => { const expected = Date.now() + 1000; assert.ok(Math.abs(job.due - expected) < 500); });',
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
    { code: 'it("counts", () => { assert.equal(rows[0]?.n ?? 0, 3); });', filename: inTest },
    {
      code: 'it("finds", () => { const entry = list.find(isWanted); assert.equal(entry?.name, "x"); assert.equal(entry?.error, undefined); });',
      filename: inTest,
    },
    {
      code: 'it("aligns", () => { assert.ok(Math.abs(left - right) < 2); expect(Math.abs(top - bottom)).toBeLessThan(2); });',
      filename: inTest,
    },
    {
      code: 'it("asks", async () => { const { calls } = await run(); assert.equal(calls, 2); assert.ok(calls < 3); });',
      filename: inTest,
    },
    {
      code: 'it("asks", () => { expect(ask).toHaveBeenCalled(); expect(ask.mock.calls.length).toBeLessThan(5); });',
      filename: inTest,
    },
    {
      code: 'it("deletes", async () => { const gone = await request.delete(path); expect([204, 404]).toContain(gone.status()); });',
      filename: inTest,
    },
    {
      code: 'it("refuses", async () => { const answers = await both(); assert.deepEqual(answers.map(({ status }) => status).toSorted(), [200, 409]); });',
      filename: inTest,
    },
    {
      code: 'it("fails", async () => { await expect(run()).rejects.toThrow(TypeError); });',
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
    {
      code: 'it("counts", () => { const left = rows[0]?.n || 0; expect(left).toBeLessThanOrEqual(0); });',
      filename: inTest,
      errors: [{ messageId: "absent" }],
    },
    {
      code: 'it("hides", () => { const said = (row.error ?? "").includes("secret"); assert.equal(said, false); });',
      filename: inTest,
      errors: [{ messageId: "absent" }],
    },
    {
      code: 'it("ends", () => { assert.notEqual(jobs.at(-1)?.state, "failed"); });',
      filename: inTest,
      errors: [{ messageId: "absent" }],
    },
    {
      code: 'it("reads", async () => { const note = await noteOf(1); if (!note) return; assert.equal(note.body, "x"); });',
      filename: inTest,
      errors: [{ messageId: "absent" }],
    },
    {
      code: 'it("reads", async () => { const note = await noteOf(1); if (note) { assert.equal(note.body, "x"); } });',
      filename: inTest,
      errors: [{ messageId: "absent" }],
    },
    {
      code: 'const hidden = await page.evaluate(() => { const bar = document.querySelector("nav"); if (bar === null) return []; return [...bar.children]; });',
      filename: inTest,
      errors: [{ messageId: "absent" }],
    },
    {
      code: 'it("asks", async () => { let asked = 0; serve(() => { asked += 1; }); await run(); assert.ok(asked <= 2); });',
      filename: inTest,
      errors: [{ messageId: "onlyAtMost" }],
    },
    {
      code: 'it("asks", async () => { const { calls } = await run(); expect(calls).not.toBeGreaterThan(3); });',
      filename: inTest,
      errors: [{ messageId: "onlyAtMost" }],
    },
    {
      code: 'it("asks", () => { assert.equal(seen.size < 3, true); });',
      filename: inTest,
      errors: [{ messageId: "onlyAtMost" }],
    },
    {
      code: 'it("fails", async () => { await assert.rejects(run(), "must fail"); });',
      filename: inTest,
      errors: [{ messageId: "anyError" }],
    },
    {
      code: 'it("fails", async () => { await expect(run()).rejects.toThrow(); });',
      filename: inTest,
      errors: [{ messageId: "anyError" }],
    },
    {
      code: 'it("fails", async () => { let failed = false; try { await run(); } catch { failed = true; } assert.ok(failed); });',
      filename: inTest,
      errors: [{ messageId: "anyError" }],
    },
    {
      code: 'it("fails", async () => { const ended = await run().catch(() => "failed"); assert.equal(ended, "failed"); });',
      filename: inTest,
      errors: [{ messageId: "anyError" }],
    },
    {
      code: "const only = isLinux ? it : it.skip;",
      filename: inTest,
      errors: [{ messageId: "skipped" }],
    },
    {
      code: 'const REFUSED = new Set([401, 403]); it("refuses", async () => { const { status } = await send(); assert.ok(REFUSED.has(status)); });',
      filename: inTest,
      errors: [{ messageId: "eitherStatus" }],
    },
    {
      code: 'const isRefusal = (status) => status === 401 || status === 403; it("refuses", async () => { const answer = await send(); assert.ok(isRefusal(answer.status)); });',
      filename: inTest,
      errors: [{ messageId: "eitherStatus" }],
    },
    {
      code: 'it("refuses", async () => { const answer = await send(); expect(answer.status).toBeGreaterThanOrEqual(400); });',
      filename: inTest,
      errors: [{ messageId: "eitherStatus" }],
    },
    {
      code: 'it("refuses", async () => { const answer = await send(); if (answer.status !== 404 && answer.status !== 410) assert.fail(answer.body); });',
      filename: inTest,
      errors: [{ messageId: "eitherStatus" }],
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
    {
      code: "async function each(paths) { for (let n = 0; n < paths.length; n += 1) { const answer = await fetch(paths[n]); if (!answer.ok) return n; } }",
      filename: inTest,
    },
    {
      code: "async function pages() { let cursor = null; do { const page = await listed(cursor); cursor = page.next; } while (cursor !== null); }",
      filename: inTest,
    },
    {
      code: 'const both = await Promise.all(["a", "b"].map((slug) => settledItem(slug)));',
      filename: inTest,
    },
    {
      code: "async function served(url, end) { while (Date.now() < end) { if ((await fetch(url, { signal: AbortSignal.timeout(500) })).ok) return; await new Promise((done) => setTimeout(done, 10)); } }",
      filename: inTest,
    },
    {
      code: 'await until("swept", () => { db.exec("update scheduled_runs set last_run_at = 0"); return done(); });',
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
    {
      code: "async function asked(url, left = 3) { const answer = await fetch(url); if (!answer.ok && left > 0) return asked(url, left - 1); return answer; }",
      filename: inTest,
      errors: [{ messageId: "retry" }],
    },
    {
      code: "async function asked(url) { for (let n = 0; n < 3; n += 1) { try { return await fetch(url); } catch (error) { last = error; } } throw last; }",
      filename: inTest,
      errors: [{ messageId: "retry" }],
    },
    {
      code: "async function asked(url) { let answer = await fetch(url); if (!answer.ok) answer = await fetch(url); return answer; }",
      filename: inTest,
      errors: [{ messageId: "retry" }],
    },
    {
      code: "const asked = (run) => run().catch(() => run());",
      filename: inTest,
      errors: [{ messageId: "retry" }],
    },
    {
      code: 'async function served(url, end) { for (;;) { const answer = await fetch(url); if (answer.ok) return; if (Date.now() > end) throw new Error("late"); await new Promise((done) => setTimeout(done, 10)); } }',
      filename: inTest,
      errors: [{ messageId: "unbounded" }],
    },
    {
      code: "await vi.waitFor(async () => { await db.update(jobs).set({ due: 0 }).where(eq(jobs.id, id)); assert.ok(done()); });",
      filename: inTest,
      errors: [{ messageId: "writes" }],
    },
    {
      code: 'const hurry = () => { db.exec("update jobs set due = 0"); };\nawait expect(async () => { hurry(); expect(rows()).toEqual([]); }).toPass();',
      filename: inTest,
      errors: [{ messageId: "writes" }],
    },
    {
      code: "await Promise.all(ids.map((id) => settledItem(id)));",
      filename: inTest,
      errors: [{ messageId: "together" }],
    },
    {
      code: "async function fill() { const waiting = []; for (let n = 0; n < 40; n += 1) waiting.push(settledItem(n)); await Promise.all(waiting); }",
      filename: inTest,
      errors: [{ messageId: "together" }],
    },
    {
      code: 'async function fill() { await Promise.all(links.map((url) => send("POST", url))); await until("ready", ready); }',
      filename: inTest,
      errors: [{ messageId: "together" }],
    },
  ],
});
