import { RuleTester } from "oxlint/plugins-dev";
import { it } from "vitest";

import { elapsedClockRule } from "../tools/oxlint/threadsift/rules/elapsed-clock.ts";
import { noModuleStateRule } from "../tools/oxlint/threadsift/rules/no-module-state.ts";
import { noStubRule } from "../tools/oxlint/threadsift/rules/no-stub.ts";
import { oneSidedAgeRule } from "../tools/oxlint/threadsift/rules/one-sided-age.ts";

RuleTester.describe = (_name, run) => {
  run();
};
RuleTester.it = (name, run) => {
  it(name, run);
};

const tester = new RuleTester({
  languageOptions: { sourceType: "module", parserOptions: { lang: "ts" } },
});

tester.run("one-sided-age", oneSidedAgeRule, {
  valid: [
    "sql`${backups.madeAt} <= ${now - KEEP} or ${backups.madeAt} > ${now + KEEP}`;",
    "or(lt(backups.madeAt, now - KEEP), gt(backups.madeAt, now + KEEP));",
    "const old = row.madeAt < now - KEEP || row.madeAt > now + KEEP;",
    "sql`${backups.state} = 'held' and (${backups.madeAt} < ${now - KEEP} or (${backups.state} = 'x' and ${backups.madeAt} > ${now + KEEP}))`;",
    "and(eq(backups.state, 'held'), or(lt(backups.madeAt, now - KEEP), gt(backups.madeAt, now + KEEP)));",
    "lte(jobs.nextAttemptAt, now);",
    "const fresh = row.madeAt <= now && row.madeAt > now - KEEP;",
    "function held(madeAt, now) { if (madeAt > now) return false; return now - madeAt < KEEP; }",
    "and(lte(backups.madeAt, now), gt(backups.madeAt, now - KEEP));",
    "const old = Math.abs(now - row.madeAt) > KEEP;",
    "const soon = row.expiresAt - now < MARGIN_MS;",
    "const late = row.madeAt < now;",
    "const over = performance.now() - run.startedAt > BUDGET;",
    "function keptLongEnough(time, spanMs, now) { return sql`${time} < ${now - spanMs}`; }",
  ],
  invalid: [
    {
      code: "const fresh = Math.max(0, now - Date.parse(row.savedAt)) < 5000;",
      errors: [{ messageId: "oneSided" }],
    },
    {
      code: "const old = now.getTime() - row.savedAt.getTime() > KEEP;",
      errors: [{ messageId: "oneSided" }],
    },
    { code: "lt(backups.madeAt, now - KEEP);", errors: [{ messageId: "oneSided" }] },
    {
      code: "const limit = Date.now() - KEEP; const old = (row.madeAt ?? 0) <= limit;",
      errors: [{ messageId: "oneSided" }],
    },
    {
      code: "sql`${backups.state} = 'held' and ${backups.madeAt} < ${claim.now - KEEP}`;",
      errors: [{ messageId: "oneSided" }],
    },
    {
      code: "const old = row.madeAt > 0 && row.madeAt < now - KEEP;",
      errors: [{ messageId: "oneSided" }],
    },
    {
      code: "and(gt(backups.madeAt, 0), lt(backups.madeAt, now - KEEP));",
      errors: [{ messageId: "oneSided" }],
    },
    {
      code: "sql`${backups.madeAt} > ${0} and ${backups.madeAt} < ${now - KEEP} or ${backups.state} = 'x'`;",
      errors: [{ messageId: "oneSided" }],
    },
    {
      code: "sql`${backups.madeAt} < ${now - KEEP} and (${backups.state} = 'x' or ${backups.madeAt} > ${0})`;",
      errors: [{ messageId: "oneSided" }],
    },
    {
      code: "const old = now - KEEP >= row.madeAt; const other = row.madeAt > now + KEEP;",
      errors: [{ messageId: "oneSided" }],
    },
    { code: "const fresh = row.madeAt > now - KEEP;", errors: [{ messageId: "oneSided" }] },
    {
      code: "function held(claimedAtMs, now) { return now - claimedAtMs < LEASE_MS; }",
      errors: [{ messageId: "oneSided" }],
    },
    {
      code: "const last = row?.madeAt; const fresh = last !== undefined && last + SPACING > Date.now();",
      errors: [{ messageId: "oneSided" }],
    },
    {
      code: "const age = clock.now() - previousRun; if (age >= DAY_MS) start();",
      errors: [{ messageId: "oneSided" }],
    },
    {
      code: "sql`${now} - ${backups.madeAt} < ${KEEP}`;",
      errors: [{ messageId: "oneSided" }],
    },
    {
      code: "const cutoff = now - KEEP; and(eq(backups.state, 'held'), gt(backups.madeAt, cutoff));",
      errors: [{ messageId: "oneSided" }],
    },
  ],
});

tester.run("elapsed-clock", elapsedClockRule, {
  valid: [
    "const left = giveUpAt - performance.now();",
    "const left = row.retryAt - Date.now();",
    "report({ elapsedMs: performance.now() - run.startedAt });",
    "const cutoff = Date.now() - KEEP_MS;",
    "const expiresAt = Date.now() + SESSION_MS;",
  ],
  invalid: [
    { code: "if (Date.now() > stopAt) stop();", errors: [{ messageId: "wallClock" }] },
    {
      code: "report({ elapsedMs: Date.now() - run.startedAt });",
      errors: [{ messageId: "wallClock" }],
    },
    {
      code: "const wait = lastCall + GAP_MS - Date.now();",
      errors: [{ messageId: "wallClock" }],
    },
    {
      code: "const spent = new Date().getTime() - since;",
      errors: [{ messageId: "wallClock" }],
    },
    {
      code: "if (Number(since) < 1 || new Date() > stopAt) stop();",
      errors: [{ messageId: "wallClock" }],
    },
  ],
});

tester.run("no-stub", noStubRule, {
  valid: [
    'throw new Error("The part is missing");',
    "throw cause;",
    'throw new Error("This install target does not support folder vaults");',
    "Promise.reject(cause);",
  ],
  invalid: [
    { code: 'throw new Error("TODO: read the page");', errors: [{ messageId: "stub" }] },
    {
      code: "throw new TypeError(`Not implemented yet: ${kind}`);",
      errors: [{ messageId: "stub" }],
    },
    {
      code: 'const LATER = "Not supported yet"; const save = () => Promise.reject(new Error(LATER));',
      errors: [{ messageId: "stub" }],
    },
  ],
});

tester.run("no-module-state", noModuleStateRule, {
  valid: [
    "const LIMIT = 4;",
    "function counter() { let count = 0; return () => (count += 1); }",
    "const NAMES = new Set(['a']); export const known = (name) => NAMES.has(name);",
    "const byName = new Map(); for (const each of ALL) byName.set(each.name, each);",
    "const held = new WeakMap(); export function keep(owner, value) { held.set(owner, value); }",
    "const kept = new Map(); function made(kind, text) { const key = `${kind} ${text}`; kept.set(key, cut(text)); return kept.get(key); }",
    "function start() { const kept = new Map(); return (name, value) => kept.set(name, value); }",
  ],
  invalid: [
    { code: "let cached;", errors: [{ messageId: "shared" }] },
    { code: "export let settings = null;", errors: [{ messageId: "shared" }] },
    {
      code: "const kept = new Map(); export function read(name, load) { kept.set(name, load(name)); return kept.get(name); }",
      errors: [{ messageId: "shared" }],
    },
    {
      code: "const kept = new Map(); export async function read(name) { kept.set(name, await load(name)); }",
      errors: [{ messageId: "shared" }],
    },
    {
      code: "const held = {}; export function origin(value) { held.origin ??= parsed(value); return held.origin; }",
      errors: [{ messageId: "shared" }],
    },
    {
      code: "export const waiting = []; const wait = (job) => { waiting.push(job); };",
      errors: [{ messageId: "shared" }],
    },
    {
      code: "class Clients { static made; } export const client = () => (Clients.made ??= connect());",
      errors: [{ messageId: "shared" }],
    },
    { code: "export const held = new Map();", errors: [{ messageId: "shared" }] },
    {
      code: "class Turns { #next = 0; take() { this.#next += 1; return this.#next; } } const turns = new Turns();",
      errors: [{ messageId: "shared" }],
    },
    {
      code: "const read = (() => { let kept; return () => (kept ??= load()); })();",
      errors: [{ messageId: "shared" }],
    },
    {
      code: "function once(work) { let kept; return () => (kept ??= work()); } const read = once(load);",
      errors: [{ messageId: "shared" }],
    },
  ],
});
