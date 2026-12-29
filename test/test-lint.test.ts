import { join } from "node:path";

import { testCleanupRule } from "../tools/oxlint/threadsift/rules/test-cleanup.ts";
import { testClockRule } from "../tools/oxlint/threadsift/rules/test-clock.ts";
import { testProofRule } from "../tools/oxlint/threadsift/rules/test-proof.ts";
import { testWaitRule } from "../tools/oxlint/threadsift/rules/test-wait.ts";
import { REPOSITORY_ROOT } from "../tools/oxlint/threadsift/shared/bindings.ts";
import { tester } from "./lint-cases.ts";

const inTest = join(REPOSITORY_ROOT, "test/any.test.ts");

const valid = (code: string) => ({ code, filename: inTest });
const invalid = (messageId: string, code: string) => ({
  code,
  filename: inTest,
  errors: [{ messageId }],
});

tester.run("test-cleanup", testCleanupRule, {
  valid: [
    valid(
      'it("warns", (t) => { process.on("warning", seen); t.onTestFinished(() => { process.off("warning", seen); }); run(); });',
    ),
    valid('process.on("warning", seen); try { run(); } finally { process.off("warning", seen); }'),
    valid("const server = createServer(); await new Promise((done) => server.close(done));"),
    valid("const ended = await Promise.allSettled(ids.map((id) => files.delete(id)));"),
    valid(
      'import { createServer } from "node:http"; import { once } from "node:events"; async function serve(run) { const server = createServer(); try { await run(); } finally { server.close(); await once(server, "close"); } }',
    ),
    valid(
      'afterAll(async () => { const ended = await Promise.allSettled([first.close(), second.close()]); assert.deepEqual(ended.filter(({ status }) => status === "rejected"), []); });',
    ),
    valid(
      "async function removedStaysRemoved(held) { await Promise.all(held.map((route) => route.fulfill({ status: 404 }))); }",
    ),
    valid(
      'it("asks", async () => { const answers = await Promise.all(paths.map((path) => send(path))); });',
    ),
  ],
  invalid: [
    invalid(
      "firstFailure",
      "async function removeFolders(folders) { await Promise.all(folders.map((folder) => rm(folder, { recursive: true }))); }",
    ),
    invalid(
      "listener",
      'process.on("warning", second); process.on("warning", seen); try { run(); } finally { process.off("warning", seen); }',
    ),
    invalid("listener", 'process.on("exit", seen); run(); process.off("exit", seen);'),
    invalid("listener", 'process.on("unhandledRejection", seen); run();'),
    invalid("ignored", "const server = createServer(); server.close();"),
    invalid("firstFailure", "await Promise.all(screens.map((screen) => screen.close()));"),
    invalid(
      "ignored",
      'import { createServer as plain } from "node:http"; const server = plain(); server.close();',
    ),
    invalid(
      "ignored",
      'import http from "node:http"; class Origin { server = http.createServer(); stop() { this.server.close(); } }',
    ),
    invalid(
      "ignored",
      "let origin; beforeAll(async () => { origin = await listening(answer); }); afterAll(() => { origin.stop(); });",
    ),
    invalid(
      "ignored",
      "async function read(tab) { try { await tab.read(); } finally { void tab.close().catch(() => null); } }",
    ),
    invalid("firstFailure", "afterAll(() => Promise.all([origin.stop(), app.close()]));"),
    invalid(
      "firstFailure",
      'it("reads", async () => { try { await run(); } finally { await Promise.all(made.map(removeOne)); } });',
    ),
  ],
});

tester.run("test-clock", testClockRule, {
  valid: [
    valid("const name = `item-${crypto.randomUUID()}`;"),
    valid('it("waits", () => { const before = Date.now(); run(before); });'),
    valid("class Clock { now = Date.now(); }"),
    valid("const started = () => Date.now();"),
    valid(
      'it("waits", () => { const from = Date.now(); run(); expect(Date.now() - from).toBeGreaterThanOrEqual(50); });',
    ),
    valid('it("prints", () => { report(`ended after ${Date.now()} ms`); });'),
    valid(
      'it("saves", () => { const savedAt = new Date().toISOString(); store({ savedAt, seenAt: Date.now() }); });',
    ),
    valid(
      'it("orders", () => { const now = Date.now(); const earlier = now - 5000; assert.ok(earlier < now); });',
    ),
    valid(
      "it('waits', () => { const due = `state = 'queued' and next_attempt_at <= ${Date.now()}`; read(due); });",
    ),
  ],
  invalid: [
    invalid("id", 'it("saves", () => { const slug = `note-${Date.now()}`; save(slug); });'),
    invalid("loaded", "const WEEKDAY = new Date().getUTCDay();"),
    invalid("loaded", 'describe("a lease", () => { const until = Date.now() + 1000; });'),
    invalid(
      "elapsed",
      'it("ends", () => { const from = performance.now(); run(); assert.ok(performance.now() - from < 200); });',
    ),
    invalid("id", 'it("saves", () => { const at = Date.now(); save("page-" + at); });'),
    invalid("id", "function item() { const id = Date.now(); return { id }; }"),
    invalid("id", "function folder(base) { return `${base}/${new Date().getTime()}`; }"),
  ],
});

tester.run("test-proof", testProofRule, {
  valid: [
    valid("assert.ok(width === 390 || width === 768);"),
    valid(
      "const allowed = (answer) => { assert.equal(answer.status, 200); };\nasync function read(path) { const response = await fetch(path); allowed(response); return response.json(); }",
    ),
    valid("function flow(page) { expect(count()).toBe(2); expect(count()).toBeLessThan(3); }"),
    valid("await assert.rejects(run(), /gone/u);"),
    valid("assert.equal(answer.status, 404);"),
    valid(
      "function flow(page) { expect(count()).toBeGreaterThan(0); expect(count()).toBeLessThan(3); }",
    ),
    valid(
      'const name = found?.name ?? "none"; const total = () => { if (row === undefined) throw new Error("no row"); return row.n; };',
    ),
    valid(
      "async function read(path) { const response = await fetch(path); assert.equal(response.status, 200); return response.json(); }",
    ),
    valid('it("counts", () => { assert.equal(rows[0]?.n ?? 0, 3); });'),
    valid(
      'it("aligns", () => { assert.ok(Math.abs(left - right) < 2); expect(Math.abs(top - bottom)).toBeLessThan(2); });',
    ),
    valid(
      'it("asks", async () => { const { calls } = await run(); assert.equal(calls, 2); assert.ok(calls < 3); });',
    ),
    valid(
      'it("asks", () => { expect(ask).toHaveBeenCalled(); expect(ask.mock.calls.length).toBeLessThan(5); });',
    ),
    valid(
      'it("deletes", async () => { const gone = await request.delete(path); expect([204, 404]).toContain(gone.status()); });',
    ),
    valid(
      'it("refuses", async () => { const answers = await both(); assert.deepEqual(answers.map(({ status }) => status).toSorted(), [200, 409]); });',
    ),
    valid('it("fails", async () => { await expect(run()).rejects.toThrow(TypeError); });'),
  ],
  invalid: [
    invalid(
      "unreadStatus",
      "async function read(path) { const response = await fetch(path); assert.ok(response); return response.json(); }",
    ),
    invalid(
      "unreadStatus",
      "async function read(path) { const response = await fetch(path); report(response.status); return response.json(); }",
    ),
    invalid(
      "onlyAtMost",
      'it("asks", () => { expect(asked()).toBeDefined(); expect(asked()).toBeLessThanOrEqual(2); });',
    ),
    invalid(
      "onlyAtMost",
      'it("asks", () => { expect(asked()).toBeGreaterThanOrEqual(0); expect(asked()).toBeLessThanOrEqual(2); });',
    ),
    invalid("anyError", 'assert.throws(() => parse(""));'),
    invalid("eitherStatus", "assert.ok(answer.status === 401 || answer.status === 403);"),
    invalid("onlyAtMost", 'it("asks", () => { expect(asked()).toBeLessThanOrEqual(2); });'),
    invalid("absent", "const tagsOf = (row) => row?.tags ?? [];"),
    invalid(
      "unreadStatus",
      "async function read(path) { const response = await fetch(path); return response.json(); }",
    ),
    invalid(
      "absent",
      'it("counts", () => { const left = rows[0]?.n || 0; expect(left).toBeLessThanOrEqual(0); });',
    ),
    invalid(
      "absent",
      'it("hides", () => { const said = (row.error ?? "").includes("secret"); assert.equal(said, false); });',
    ),
    invalid(
      "onlyAtMost",
      'it("asks", async () => { let asked = 0; serve(() => { asked += 1; }); await run(); assert.ok(asked <= 2); });',
    ),
    invalid(
      "onlyAtMost",
      'it("asks", async () => { const { calls } = await run(); expect(calls).not.toBeGreaterThan(3); });',
    ),
    invalid("onlyAtMost", 'it("asks", () => { assert.equal(seen.size < 3, true); });'),
    invalid("anyError", 'it("fails", async () => { await assert.rejects(run(), "must fail"); });'),
    invalid("anyError", 'it("fails", async () => { await expect(run()).rejects.toThrow(); });'),
    invalid(
      "anyError",
      'it("fails", async () => { let failed = false; try { await run(); } catch { failed = true; } assert.ok(failed); });',
    ),
    invalid(
      "anyError",
      'it("fails", async () => { const ended = await run().catch(() => "failed"); assert.equal(ended, "failed"); });',
    ),
    invalid(
      "eitherStatus",
      'const REFUSED = new Set([401, 403]); it("refuses", async () => { const { status } = await send(); assert.ok(REFUSED.has(status)); });',
    ),
    invalid(
      "eitherStatus",
      'const isRefusal = (status) => status === 401 || status === 403; it("refuses", async () => { const answer = await send(); assert.ok(isRefusal(answer.status)); });',
    ),
    invalid(
      "eitherStatus",
      'it("refuses", async () => { const answer = await send(); expect(answer.status).toBeGreaterThanOrEqual(400); });',
    ),
    invalid(
      "eitherStatus",
      'it("refuses", async () => { const answer = await send(); if (answer.status !== 404 && answer.status !== 410) assert.fail(answer.body); });',
    ),
  ],
});

tester.run("test-wait", testWaitRule, {
  valid: [
    valid(
      'await until("due", () => { db.exec("update jobs set due = 0 where state = \'queued\'"); return done(); });',
    ),
    valid(
      "await until('due', () => { db.exec(\"update jobs set due = 0 where kind = 'restore' and state = 'queued'\"); return done(); });",
    ),
    valid("await inOrder(links, (link) => paste(link));"),
    valid(
      "for (let n = 0; n < 3 && !answer.ok; n += 1) { answer = await ask(); await pause(100); }",
    ),
    valid(
      "async function each(paths) { for (let n = 0; n < paths.length; n += 1) { const answer = await fetch(paths[n]); if (!answer.ok) return n; } }",
    ),
    valid(
      "async function pages() { let cursor = null; do { const page = await listed(cursor); cursor = page.next; } while (cursor !== null); }",
    ),
    valid('const both = await Promise.all(["a", "b"].map((slug) => settledItem(slug)));'),
    valid(
      'await until("swept", () => { db.exec("update scheduled_runs set last_run_at = 0"); return done(); });',
    ),
  ],
  invalid: [
    invalid(
      "writes",
      "await until('due', () => { db.exec(\"update jobs set due = 0 where kind = 'state'\"); return done(); });",
    ),
    invalid(
      "writes",
      'await expect.poll(() => { db.exec("update tokens set used = 0 where id = 1"); return rows(); }).toBe(1);',
    ),
    invalid(
      "together",
      'const saveAndWait = async (url) => { const { id } = await send("POST", url); await settledItem(id); };\nawait Promise.all(links.map((link) => saveAndWait(link)));',
    ),
    invalid(
      "retry",
      "let answer = await ask(); for (let n = 0; n < 3 && !answer.ok; n += 1) { answer = await ask(); }",
    ),
    invalid(
      "retry",
      "async function asked(url, left = 3) { const answer = await fetch(url); if (!answer.ok && left > 0) return asked(url, left - 1); return answer; }",
    ),
    invalid(
      "retry",
      "async function asked(url) { for (let n = 0; n < 3; n += 1) { try { return await fetch(url); } catch (error) { last = error; } } throw last; }",
    ),
    invalid(
      "retry",
      "async function asked(url) { let answer = await fetch(url); if (!answer.ok) answer = await fetch(url); return answer; }",
    ),
    invalid("retry", "const asked = (run) => run().catch(() => run());"),
    invalid(
      "writes",
      "await vi.waitFor(async () => { await db.update(jobs).set({ due: 0 }).where(eq(jobs.id, id)); assert.ok(done()); });",
    ),
    invalid(
      "writes",
      'const hurry = () => { db.exec("update jobs set due = 0"); };\nawait expect(async () => { hurry(); expect(rows()).toEqual([]); }).toPass();',
    ),
    invalid("together", "await Promise.all(ids.map((id) => settledItem(id)));"),
    invalid(
      "together",
      "async function fill() { const waiting = []; for (let n = 0; n < 40; n += 1) waiting.push(settledItem(n)); await Promise.all(waiting); }",
    ),
    invalid(
      "together",
      'async function fill() { await Promise.all(links.map((url) => send("POST", url))); await until("ready", ready); }',
    ),
  ],
});

tester.run("test-cleanup at the end", testCleanupRule, {
  valid: [
    valid(
      'it("a", async () => { const app = await start(); onTestFinished(() => stopServer(app)); await run(); await app.close(); });',
    ),
    valid(
      'it("a", async () => { const app = await start(); onTestFinished(app.close); await run(); await app.close(); });',
    ),
    valid(
      'it("a", async () => { const app = await start(); onTestFinished(() => app.close()); await app.request(); await app.close(); });',
    ),
    valid('it("a", () => { const db = open(); try { db.run(); } finally { db.close(); } });'),
    valid(
      'it("a", async () => { const server = await start(); await server.close(); assert.equal(await reached(server.url), false); });',
    ),
    valid('it("a", async () => { await using pool = await openPool(); await pool.query(); });'),
    valid(
      'it("a", async () => { const lock = await claim(); await work(lock); await lock.release(); });',
    ),
  ],
  invalid: [
    invalid(
      "atEnd",
      'it("a", async () => { const app = await start(); onTestFinished(() => log(app.url)); await run(); await app.close(); });',
    ),
    invalid(
      "atEnd",
      'it("a", async () => { try { const app = await start(); await run(); await app.close(); } finally { clearInterval(timer); } });',
    ),
    invalid(
      "atEnd",
      'it("a", async () => { const folder = await mkdtemp("x-"); await run(folder); assert.ok(exists(folder)); await rm(folder, { recursive: true }); });',
    ),
    invalid(
      "atEnd",
      'it("a", async () => { const { url, stop } = await launch(); assert.equal((await fetch(url)).status, 200); await stop(); });',
    ),
    invalid(
      "atEnd",
      'it("a", () => { const unsubscribe = store.subscribe(seen); store.set(1); assert.equal(calls, 1); unsubscribe(); });',
    ),
    invalid(
      "atEnd",
      'it("a", async () => { const server = listening(); await ask(server); server.close(); await once(server, "close"); });',
    ),
  ],
});

tester.run("test-clock windows", testClockRule, {
  valid: [
    valid(
      'it("a", async () => { const asked = Date.now(); await act(); const job = await queued(); assert.ok(job.dueAt >= asked + 55_000); });',
    ),
    valid(
      'import { atClock } from "./clock.ts"; it("a", () => atClock(1, () => { assert.ok(Date.now() - row.savedAt < 2000); }));',
    ),
    valid(
      'describe("d", () => { beforeEach(() => { vi.useFakeTimers({ now: 0 }); }); it("b", () => { assert.ok(Date.now() - row.at < 1000); }); });',
    ),
    valid(
      'it("a", async () => { const before = Date.now(); await act(); assert.ok(row.at - before >= 0); assert.ok(before - row.at <= 0); });',
    ),
    valid(
      'it("a", async () => { const before = Date.now(); await act(); expect(row.at).toBeGreaterThanOrEqual(before + 5); expect(row.at).toBeLessThanOrEqual(Date.now() + 5); });',
    ),
    valid(
      'it("a", async () => { vi.setSystemTime(0); await act(); assert.equal(row.at, Date.now() + 5000); });',
    ),
    valid(
      'it("a", async () => { const notBefore = Date.now() - 1000; await act(); assert.ok(row.at > notBefore); });',
    ),
    valid(
      'it("a", () => { assert.ok(row.expiresAt > Date.now()); assert.equal(row.expiresAt - row.createdAt, DAY_MS); });',
    ),
  ],
  invalid: [
    invalid(
      "window",
      'import { atClock, SteppedClock } from "./clock.ts"; it("a", () => { assert.ok(Date.now() - row.savedAt < 2000); });',
    ),
    invalid(
      "window",
      'it("a", async () => { const job = await queued(); const asked = Date.now(); assert.ok(job.dueAt > asked + 55_000); });',
    ),
    invalid(
      "window",
      'it("a", async () => { const [row] = await stored(); const asked = Date.now(); expect(row.until - asked).toBeGreaterThan(500_000); });',
    ),
    invalid(
      "window",
      'describe("d", () => { it("a", () => { vi.setSystemTime(0); vi.useRealTimers(); }); it("b", () => { assert.ok(Date.now() - row.at < 1000); }); });',
    ),
    invalid(
      "window",
      'it("a", () => { vi.useFakeTimers(); vi.useRealTimers(); assert.ok(Date.now() - row.at < 1000); });',
    ),
    invalid(
      "window",
      'it("b", () => { const now = Date.now(); assert.ok(now - row.at < 1000); });',
    ),
    invalid("window", 'it("a", () => { assert.ok(Date.now() - row.savedAt < 2000); });'),
    invalid(
      "window",
      'it("a", async () => { const before = Date.now(); await act(); assert.ok(row.expiresAt - before <= 60_100); });',
    ),
    invalid("window", 'it("a", () => { expect(job.due).toBeGreaterThan(Date.now() + 29_000); });'),
    invalid("window", 'it("a", () => { expect(job.due).toBeCloseTo(Date.now() + 30_000, -3); });'),
    invalid(
      "window",
      'it("a", () => { const age = Date.now() - row.createdAt; assert.ok(age < 1000); });',
    ),
    invalid(
      "window",
      'it("a", () => { const start = new Date(); run(); assert.equal(Math.round((start.getTime() - row.at) / 1000), 0); });',
    ),
  ],
});

tester.run("test-proof skips", testProofRule, {
  valid: [
    valid(
      'await expect.poll(() => page.evaluate(() => document.querySelector(".slot")?.scrollTop ?? 0)).toBeGreaterThan(0);',
    ),
    valid(
      'it("a", () => { const state = run(); assert.equal(state.kind, "ready"); if (state.kind !== "ready") return; assert.ok(state.value); });',
    ),
    valid(
      'test("a", async () => { await test.step("save", async () => { if (!token) return; await save(token); }); });',
    ),
    valid('it("a", { timeout: 5000 }, () => {});'),
  ],
  invalid: [
    invalid("skipped", 'it("a", ({ expect }) => { if (!ready) return; expect(result).toBe(1); });'),
    invalid(
      "skipped",
      'it("a", () => { if (flag) { assert.ok(one); } if (!ready) return; assert.ok(two); });',
    ),
    invalid("skipped", 'it("a", { skip: !onLinux }, () => {});'),
    invalid("skipped", 'const options = { todo: true }; it("a", options, () => {});'),
    invalid(
      "skipped",
      'it("a", async () => { if (!(await resolves())) return; assert.ok(await refused()); });',
    ),
  ],
});

tester.run("test-wait polls and sleeps", testWaitRule, {
  valid: [
    valid('for await (const line of lines) { if (line === "ready") break; }'),
    valid(
      'it("a", async () => { const pending = run(); await Promise.race([pending, delay(5000).then(() => assert.fail())]); await pending; });',
    ),
    valid("while (queue.length > 0) { samples.push(Date.now()); await handle(queue.shift()); }"),
    valid(
      'it("a", async () => { const saving = send(); while (!(await Promise.race([seen(), expired]))) await delay(10); await saving; });',
    ),
    valid("async function retry() { await delay(50); return retry(); } await retry();"),
    valid(
      "for (;;) { const value = await Promise.race([read(), expired]); if (value) break; await delay(10); }",
    ),
    valid(
      "while (!done) { done = (await fetch(url, { signal: AbortSignal.timeout(500) })).ok; await delay(10); }",
    ),
    valid("for (;;) { const { done } = await reader.read(); if (done) break; }"),
    valid(
      'it("a", async () => { vi.spyOn(net, "get").mockImplementation(async () => { await delay(10); return answer; }); });',
    ),
    valid(
      'it("a", async () => { const pending = run(); await Promise.race([pending, delay(5000).then(fail)]); await pending; });',
    ),
  ],
  invalid: [
    invalid(
      "hangs",
      "const end = Date.now() + 5000; for await (const chunk of body) { if (Date.now() > end) break; }",
    ),
    invalid(
      "hangs",
      "const reader = body.getReader(); while (Date.now() < deadline) { if ((await reader.read()).done) break; }",
    ),
    {
      code: "let seen = 0; while (seen === 0) { seen = await count(); if (performance.now() - from > 5000) throw late; }",
      filename: inTest,
      errors: [{ messageId: "hangs" }, { messageId: "retry" }],
    },
    invalid(
      "sleeps",
      'it("a", async () => { const saving = send(); await Promise.race([saving, delay(300)]); release(); await saving; });',
    ),
    invalid(
      "sleeps",
      'it("a", async () => { const saving = page.click(); await page.evaluate(() => new Promise((done) => setTimeout(done, 500))); release(); await saving; });',
    ),
    invalid(
      "hangs",
      "for (let i = 0; i < 10; i++) { if ((await fetch(url)).ok) break; await delay(50); }",
    ),
    invalid(
      "hangs",
      "while (Date.now() < deadline) { if (await Promise.any([read(), delay(100).then(fail)])) break; await delay(50); }",
    ),
    invalid(
      "hangs",
      "while (Date.now() < deadline) { if (await status.read()) break; await delay(50); }",
    ),
    invalid(
      "sleeps",
      'it("a", async () => { for (const id of ids) { const pending = run(id); await delay(50); release(); await pending; } });',
    ),
    invalid(
      "hangs",
      "const deadline = Date.now() + 5000; while (Date.now() < deadline) { if ((await fetch(url)).ok) return; await delay(100); }",
    ),
    invalid(
      "hangs",
      "async function waitFor(read) { const value = await read(); if (value) return value; await delay(20); return waitFor(read); }",
    ),
    invalid(
      "hangs",
      "for (let waited = 0; waited < 5000; waited += 50) { if (await isUp()) return; await delay(50); }",
    ),
    invalid(
      "sleeps",
      'it("a", async () => { const saving = send(); await new Promise((done) => setTimeout(done, 100)); release(); await saving; });',
    ),
    invalid(
      "sleeps",
      'const settle = () => new Promise((done) => setTimeout(done, 50)); it("a", async () => { const pending = run(); await settle(); controller.abort(); await assert.rejects(pending, /abort/u); });',
    ),
  ],
});
