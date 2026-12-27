import { RuleTester } from "oxlint/plugins-dev";
import { it } from "vitest";

import { noOverlappingIntervalRule } from "../tools/oxlint/threadsift/rules/no-overlapping-interval.ts";

RuleTester.describe = (_name, run) => {
  run();
};
RuleTester.it = (name, run) => {
  it(name, run);
};

new RuleTester({ languageOptions: { sourceType: "module", parserOptions: { lang: "ts" } } }).run(
  "no-overlapping-interval",
  noOverlappingIntervalRule,
  {
    valid: [
      { name: "work without a wait", code: "setInterval(() => { count += 1; }, 1000);" },
      {
        name: "a callback that returns while a run is working",
        code: "setInterval(async () => { if (busy) return; busy = true; await poll(); busy = false; }, 1000);",
      },
      {
        name: "a method that returns while a run is working",
        code: "class Loop { start() { setInterval(() => { void this.run(); }, 1000); } async run() { if (this.busy) { return; } this.busy = true; await poll(); this.busy = false; } }",
      },
    ],
    invalid: [
      {
        name: "a callback that awaits",
        code: "setInterval(async () => { await poll(); }, 1000);",
        errors: [{ messageId: "overlaps" }],
      },
      {
        name: "a continuation in the callback",
        code: "setInterval(() => { poll().catch(report); }, 1000);",
        errors: [{ messageId: "overlaps" }],
      },
      {
        name: "a method that is handed over",
        code: "class Loop { start() { setInterval(this.run.bind(this), 1000); } async run() { await poll(); } }",
        errors: [{ messageId: "overlaps" }],
      },
      {
        name: "an early return that asks something else",
        code: "class Loop { start() { setInterval(() => { void this.run(); }, 1000); } async run() { if (!this.enabled) return; await poll(); } }",
        errors: [{ messageId: "overlaps" }],
      },
      {
        name: "a mark that nothing sets",
        code: "let busy = false; setInterval(async () => { if (busy) return; await poll(); }, 1000);",
        errors: [{ messageId: "overlaps" }],
      },
      {
        name: "a method of the same name in another class",
        code: "class Loop { start() { setInterval(() => { void this.run(); }, 1000); } async run() { await poll(); } } class Quiet { async run() { if (this.busy) return; this.busy = true; await poll(); this.busy = false; } }",
        errors: [{ messageId: "overlaps" }],
      },
      {
        name: "work behind another function",
        code: "class Loop { start() { setInterval(() => { this.wake(); }, 1000); } wake() { void this.run(); } async run() { await poll(); } }",
        errors: [{ messageId: "overlaps" }],
      },
      {
        name: "a function of the module",
        code: "async function sweep() { await poll(); } setInterval(() => { void sweep(); }, 1000);",
        errors: [{ messageId: "overlaps" }],
      },
    ],
  },
);
