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
    "const fresh = row.madeAt > now - KEEP;",
  ],
  invalid: [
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
  ],
});

tester.run("no-stub", noStubRule, {
  valid: ['throw new Error("The part is missing");', "throw cause;"],
  invalid: [
    { code: 'throw new Error("TODO: read the page");', errors: [{ messageId: "stub" }] },
    {
      code: "throw new TypeError(`Not implemented yet: ${kind}`);",
      errors: [{ messageId: "stub" }],
    },
  ],
});

tester.run("no-module-state", noModuleStateRule, {
  valid: ["const LIMIT = 4;", "function counter() { let count = 0; return () => (count += 1); }"],
  invalid: [
    { code: "let cached;", errors: [{ messageId: "shared" }] },
    { code: "export let settings = null;", errors: [{ messageId: "shared" }] },
  ],
});
