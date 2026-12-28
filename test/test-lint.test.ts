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
      code: 'it("warns", (t) => { process.on("warning", seen); t.onTestFinished(() => { process.off("warning", seen); }); run(); });',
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
      code: "async function removedStaysRemoved(held) { await Promise.all(held.map((route) => route.fulfill({ status: 404 }))); }",
      filename: inTest,
    },
    {
      code: 'it("asks", async () => { const answers = await Promise.all(paths.map((path) => send(path))); });',
      filename: inTest,
    },
  ],
  invalid: [
    {
      code: "async function removeFolders(folders) { await Promise.all(folders.map((folder) => rm(folder, { recursive: true }))); }",
      filename: inTest,
      errors: [{ messageId: "firstFailure" }],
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
      code: "const WEEKDAY = new Date().getUTCDay();",
      filename: inTest,
      errors: [{ messageId: "loaded" }],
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
      code: 'await until("due", () => { db.exec("update jobs set due = 0 where state = \'queued\'"); return done(); });',
      filename: inTest,
    },
    {
      code: "await until('due', () => { db.exec(\"update jobs set due = 0 where kind = 'restore' and state = 'queued'\"); return done(); });",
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
      code: 'await until("swept", () => { db.exec("update scheduled_runs set last_run_at = 0"); return done(); });',
      filename: inTest,
    },
  ],
  invalid: [
    {
      code: "await until('due', () => { db.exec(\"update jobs set due = 0 where kind = 'state'\"); return done(); });",
      filename: inTest,
      errors: [{ messageId: "writes" }],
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

tester.run("test-cleanup at the end", testCleanupRule, {
  valid: [
    {
      code: "export async function ready() { await using stack = new AsyncDisposableStack(); const server = stack.use(await startServer()); await server.warm(); stack.move(); return server; }",
      filename: inTest,
    },
    {
      code: 'export function seeded() { const database = new DatabaseSync(":memory:"); database.exec(SCHEMA); return database; }',
      filename: inTest,
    },
    {
      code: 'export async function ran(tool) { const child = spawn(tool); await once(child, "close"); return { code: child.exitCode }; }',
      filename: inTest,
    },
    {
      code: "export async function opened() { const server = createServer(); return server; }",
      filename: inTest,
    },
    {
      code: 'it("a", async () => { const all = await list(); const before = await look(); assert.deepEqual(await look(), before); });',
      filename: inTest,
    },
    { code: 'it("a", () => { cache["k"] = 1; run(); delete cache["k"]; });', filename: inTest },
    {
      code: 'it("a", async () => { const app = await start(); onTestFinished(() => stopServer(app)); await run(); await app.close(); });',
      filename: inTest,
    },
    {
      code: 'it("a", async () => { const app = await start(); onTestFinished(app.close); await run(); await app.close(); });',
      filename: inTest,
    },
    {
      code: 'it("a", async () => { const app = await start(); onTestFinished(() => app.close()); await app.request(); await app.close(); });',
      filename: inTest,
    },
    {
      code: 'it("a", () => { const db = open(); try { db.run(); } finally { db.close(); } });',
      filename: inTest,
    },
    {
      code: 'it("a", async () => { const server = await start(); await server.close(); assert.equal(await reached(server.url), false); });',
      filename: inTest,
    },
    {
      code: 'it("a", async () => { await using pool = await openPool(); await pool.query(); });',
      filename: inTest,
    },
    {
      code: 'it("a", async () => { const lock = await claim(); await work(lock); await lock.release(); });',
      filename: inTest,
    },
  ],
  invalid: [
    {
      code: "export async function signedIn() { const context = await browser.newContext(); await signIn(context); return context; }",
      filename: inTest,
      errors: [{ messageId: "unheld" }],
    },
    {
      code: 'export async function served(folder) { const child = spawn("node", [folder]); await listeningLine(child); return { child, folder }; }',
      filename: inTest,
      errors: [{ messageId: "unheld" }],
    },
    {
      code: "export async function library() { const instance = await Instance.start(); await instance.setUp(); return new Library(instance); }",
      filename: inTest,
      errors: [{ messageId: "unheld" }],
    },
    {
      code: 'export function locked(file) { const holder = new DatabaseSync(file); holder.exec("begin immediate"); return () => { holder.close(); }; }',
      filename: inTest,
      errors: [{ messageId: "unheld" }],
    },
    {
      code: 'it("a", () => { process.env.HOME = "/tmp/a"; assert.equal(home(), "/tmp/a"); delete process.env.HOME; });',
      filename: inTest,
      errors: [{ messageId: "atEnd" }],
    },
    {
      code: 'it("a", async () => { const saved = await (await api.get("/look")).json(); await api.patch("/look", { data: dark }); await expect(page).toBeDark(); await api.patch("/look", { data: saved }); });',
      filename: inTest,
      errors: [{ messageId: "atEnd" }],
    },
    {
      code: 'it("a", async () => { const previous = await readSettings(); await choose("b"); assert.equal(await chosen(), "b"); await writeSettings(previous); });',
      filename: inTest,
      errors: [{ messageId: "atEnd" }],
    },
    {
      code: 'it("a", async () => { const app = await start(); onTestFinished(() => log(app.url)); await run(); await app.close(); });',
      filename: inTest,
      errors: [{ messageId: "atEnd" }],
    },
    {
      code: 'it("a", async () => { try { const app = await start(); await run(); await app.close(); } finally { clearInterval(timer); } });',
      filename: inTest,
      errors: [{ messageId: "atEnd" }],
    },
    {
      code: 'it("a", async () => { const folder = await mkdtemp("x-"); await run(folder); assert.ok(exists(folder)); await rm(folder, { recursive: true }); });',
      filename: inTest,
      errors: [{ messageId: "atEnd" }],
    },
    {
      code: 'it("a", () => { const spy = vi.spyOn(console, "warn"); run(); assert.equal(spy.mock.calls.length, 1); spy.mockRestore(); });',
      filename: inTest,
      errors: [{ messageId: "atEnd" }],
    },
    {
      code: 'it("a", async () => { const { url, stop } = await launch(); assert.equal((await fetch(url)).status, 200); await stop(); });',
      filename: inTest,
      errors: [{ messageId: "atEnd" }],
    },
    {
      code: 'it("a", () => { const unsubscribe = store.subscribe(seen); store.set(1); assert.equal(calls, 1); unsubscribe(); });',
      filename: inTest,
      errors: [{ messageId: "atEnd" }],
    },
    {
      code: 'it("a", () => { vi.useFakeTimers(); run(); assert.equal(calls, 1); vi.useRealTimers(); });',
      filename: inTest,
      errors: [{ messageId: "atEnd" }],
    },
    {
      code: 'it("a", () => { const saved = globalThis.fetch; globalThis.fetch = fake; run(); assert.equal(calls, 1); globalThis.fetch = saved; });',
      filename: inTest,
      errors: [{ messageId: "atEnd" }],
    },
    {
      code: 'it("a", async () => { const server = listening(); await ask(server); server.close(); await once(server, "close"); });',
      filename: inTest,
      errors: [{ messageId: "atEnd" }],
    },
  ],
});

tester.run("test-clock windows", testClockRule, {
  valid: [
    {
      code: 'describe("d", () => { beforeEach(() => { vi.useFakeTimers({ now: 0 }); }); it("b", () => { assert.ok(Date.now() - row.at < 1000); }); });',
      filename: inTest,
    },
    {
      code: 'it("a", async () => { const before = Date.now(); await act(); assert.ok(row.at - before >= 0); assert.ok(before - row.at <= 0); });',
      filename: inTest,
    },
    {
      code: 'it("a", async () => { const before = Date.now(); await act(); expect(row.at).toBeGreaterThanOrEqual(before + 5); expect(row.at).toBeLessThanOrEqual(Date.now() + 5); });',
      filename: inTest,
    },
    {
      code: 'it("a", async () => { vi.setSystemTime(0); await act(); assert.equal(row.at, Date.now() + 5000); });',
      filename: inTest,
    },
    {
      code: 'it("a", async () => { const notBefore = Date.now() - 1000; await act(); assert.ok(row.at > notBefore); });',
      filename: inTest,
    },
    {
      code: 'it("a", () => { assert.ok(row.expiresAt > Date.now()); assert.equal(row.expiresAt - row.createdAt, DAY_MS); });',
      filename: inTest,
    },
  ],
  invalid: [
    {
      code: 'describe("d", () => { it("a", () => { vi.setSystemTime(0); vi.useRealTimers(); }); it("b", () => { assert.ok(Date.now() - row.at < 1000); }); });',
      filename: inTest,
      errors: [{ messageId: "window" }],
    },
    {
      code: 'it("a", () => { vi.useFakeTimers(); vi.useRealTimers(); assert.ok(Date.now() - row.at < 1000); });',
      filename: inTest,
      errors: [{ messageId: "window" }],
    },
    {
      code: 'it("b", () => { const now = Date.now(); assert.ok(now - row.at < 1000); });',
      filename: inTest,
      errors: [{ messageId: "window" }],
    },
    {
      code: 'it("a", () => { assert.ok(Date.now() - row.savedAt < 2000); });',
      filename: inTest,
      errors: [{ messageId: "window" }],
    },
    {
      code: 'it("a", async () => { const before = Date.now(); await act(); assert.ok(row.expiresAt - before <= 60_100); });',
      filename: inTest,
      errors: [{ messageId: "window" }],
    },
    {
      code: 'it("a", () => { expect(job.due).toBeGreaterThan(Date.now() + 29_000); });',
      filename: inTest,
      errors: [{ messageId: "window" }],
    },
    {
      code: 'it("a", () => { expect(job.due).toBeCloseTo(Date.now() + 30_000, -3); });',
      filename: inTest,
      errors: [{ messageId: "window" }],
    },
    {
      code: 'it("a", () => { const age = Date.now() - row.createdAt; assert.ok(age < 1000); });',
      filename: inTest,
      errors: [{ messageId: "window" }],
    },
    {
      code: 'it("a", () => { const start = new Date(); run(); assert.equal(Math.round((start.getTime() - row.at) / 1000), 0); });',
      filename: inTest,
      errors: [{ messageId: "window" }],
    },
  ],
});

tester.run("test-proof seals and skips", testProofRule, {
  valid: [
    {
      code: 'const names = () => db.rows("select name, sealed_key from keys")[0]?.name; const before = names(); await rename(); assert.notEqual(names().name, before.name);',
      filename: inTest,
    },
    {
      code: 'const opened = () => secrets.open(db.rows("select sealed_key from keys")[0]); const before = await opened(); await rotate(); assert.notEqual(await opened(), before);',
      filename: inTest,
    },
    {
      code: 'await expect.poll(() => page.evaluate(() => document.querySelector(".slot")?.scrollTop ?? 0)).toBeGreaterThan(0);',
      filename: inTest,
    },
    {
      code: "assert.notEqual(await secrets.open(a.sealed_key, SEALED_AS.key), await secrets.open(b.sealed_key, SEALED_AS.key));",
      filename: inTest,
    },
    { code: 'assert.notEqual(row.sealed_key, "sk-plaintext");', filename: inTest },
    { code: "assert.notEqual(row.sealed_key, row.key_digest);", filename: inTest },
    {
      code: 'it("a", () => { const state = run(); assert.equal(state.kind, "ready"); if (state.kind !== "ready") return; assert.ok(state.value); });',
      filename: inTest,
    },
    {
      code: 'test("a", async () => { await test.step("save", async () => { if (!token) return; await save(token); }); });',
      filename: inTest,
    },
    { code: 'it("a", { timeout: 5000 }, () => {});', filename: inTest },
  ],
  invalid: [
    {
      code: 'const kept = () => db.rows("select sealed_session as s from account")[0]?.s; const before = kept(); await connect(); assert.notEqual(kept(), before);',
      filename: inTest,
      errors: [{ messageId: "resealed" }],
    },
    {
      code: 'function stored(instance) { return instance.database.rows(Row, "select sealed_token from settings"); } const first = stored(instance); await save(); assert.notDeepStrictEqual(stored(instance), first);',
      filename: inTest,
      errors: [{ messageId: "resealed" }],
    },
    {
      code: 'it("a", ({ expect }) => { if (!ready) return; expect(result).toBe(1); });',
      filename: inTest,
      errors: [{ messageId: "skipped" }],
    },
    {
      code: 'it("a", () => { if (flag) { assert.ok(one); } if (!ready) return; assert.ok(two); });',
      filename: inTest,
      errors: [{ messageId: "skipped" }],
    },
    {
      code: "assert.notStrictEqual(after.sealedToken, before.sealedToken);",
      filename: inTest,
      errors: [{ messageId: "resealed" }],
    },
    {
      code: "expect(row().sealed_api_key).not.toBe(first.sealed_api_key);",
      filename: inTest,
      errors: [{ messageId: "resealed" }],
    },
    {
      code: "const { sealed_key: before } = saved(); await rotate(); assert.ok(saved().sealed_key !== before);",
      filename: inTest,
      errors: [{ messageId: "resealed" }],
    },
    {
      code: 'it("a", { skip: !onLinux }, () => {});',
      filename: inTest,
      errors: [{ messageId: "skipped" }],
    },
    {
      code: 'const options = { todo: true }; it("a", options, () => {});',
      filename: inTest,
      errors: [{ messageId: "skipped" }],
    },
    {
      code: 'it("a", async () => { if (!(await resolves())) return; assert.ok(await refused()); });',
      filename: inTest,
      errors: [{ messageId: "skipped" }],
    },
  ],
});

tester.run("test-wait polls and sleeps", testWaitRule, {
  valid: [
    { code: 'for await (const line of lines) { if (line === "ready") break; }', filename: inTest },
    {
      code: 'it("a", async () => { const pending = run(); await Promise.race([pending, delay(5000).then(() => assert.fail())]); await pending; });',
      filename: inTest,
    },
    {
      code: "while (queue.length > 0) { samples.push(Date.now()); await handle(queue.shift()); }",
      filename: inTest,
    },
    {
      code: 'it("a", async () => { const saving = send(); while (!(await Promise.race([seen(), expired]))) await delay(10); await saving; });',
      filename: inTest,
    },
    {
      code: "async function retry() { await delay(50); return retry(); } await retry();",
      filename: inTest,
    },
    {
      code: "for (;;) { const value = await Promise.race([read(), expired]); if (value) break; await delay(10); }",
      filename: inTest,
    },
    {
      code: "while (!done) { done = (await fetch(url, { signal: AbortSignal.timeout(500) })).ok; await delay(10); }",
      filename: inTest,
    },
    {
      code: "for (;;) { const { done } = await reader.read(); if (done) break; }",
      filename: inTest,
    },
    {
      code: 'it("a", async () => { vi.spyOn(net, "get").mockImplementation(async () => { await delay(10); return answer; }); });',
      filename: inTest,
    },
    {
      code: 'it("a", async () => { const pending = run(); await Promise.race([pending, delay(5000).then(fail)]); await pending; });',
      filename: inTest,
    },
  ],
  invalid: [
    {
      code: "const end = Date.now() + 5000; for await (const chunk of body) { if (Date.now() > end) break; }",
      filename: inTest,
      errors: [{ messageId: "hangs" }],
    },
    {
      code: "const reader = body.getReader(); while (Date.now() < deadline) { if ((await reader.read()).done) break; }",
      filename: inTest,
      errors: [{ messageId: "hangs" }],
    },
    {
      code: "let seen = 0; while (seen === 0) { seen = await count(); if (performance.now() - from > 5000) throw late; }",
      filename: inTest,
      errors: [{ messageId: "hangs" }, { messageId: "retry" }],
    },
    {
      code: 'it("a", async () => { const saving = send(); await Promise.race([saving, delay(300)]); release(); await saving; });',
      filename: inTest,
      errors: [{ messageId: "sleeps" }],
    },
    {
      code: 'it("a", async () => { const saving = page.click(); await page.evaluate(() => new Promise((done) => setTimeout(done, 500))); release(); await saving; });',
      filename: inTest,
      errors: [{ messageId: "sleeps" }],
    },
    {
      code: "for (let i = 0; i < 10; i++) { if ((await fetch(url)).ok) break; await delay(50); }",
      filename: inTest,
      errors: [{ messageId: "hangs" }],
    },
    {
      code: "while (Date.now() < deadline) { if (await Promise.any([read(), delay(100).then(fail)])) break; await delay(50); }",
      filename: inTest,
      errors: [{ messageId: "hangs" }],
    },
    {
      code: "while (Date.now() < deadline) { if (await status.read()) break; await delay(50); }",
      filename: inTest,
      errors: [{ messageId: "hangs" }],
    },
    {
      code: 'it("a", async () => { for (const id of ids) { const pending = run(id); await delay(50); release(); await pending; } });',
      filename: inTest,
      errors: [{ messageId: "sleeps" }],
    },
    {
      code: "const deadline = Date.now() + 5000; while (Date.now() < deadline) { if ((await fetch(url)).ok) return; await delay(100); }",
      filename: inTest,
      errors: [{ messageId: "hangs" }],
    },
    {
      code: "async function waitFor(read) { const value = await read(); if (value) return value; await delay(20); return waitFor(read); }",
      filename: inTest,
      errors: [{ messageId: "hangs" }],
    },
    {
      code: "for (let waited = 0; waited < 5000; waited += 50) { if (await isUp()) return; await delay(50); }",
      filename: inTest,
      errors: [{ messageId: "hangs" }],
    },
    {
      code: 'it("a", async () => { const saving = send(); await new Promise((done) => setTimeout(done, 100)); release(); await saving; });',
      filename: inTest,
      errors: [{ messageId: "sleeps" }],
    },
    {
      code: 'const settle = () => new Promise((done) => setTimeout(done, 50)); it("a", async () => { const pending = run(); await settle(); controller.abort(); await assert.rejects(pending, /abort/u); });',
      filename: inTest,
      errors: [{ messageId: "sleeps" }],
    },
  ],
});
