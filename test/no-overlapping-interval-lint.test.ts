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
      {
        name: "a function parameter that is held by a mark",
        code: "function keep(poll: () => Promise<void>) { let busy = false; setInterval(() => { if (busy) return; busy = true; void poll().finally(() => { busy = false; }); }, 1000); }",
      },
      {
        name: "work that starts only while nothing is working",
        code: "let busy = false; setInterval(() => { if (!busy) { busy = true; void poll().finally(() => { busy = false; }); } }, 1000);",
      },
      {
        name: "work that keeps to one run and is handed to a function that notes it",
        code: "class Loop { start() { setInterval(() => { this.wake(); }, 1000); } wake() { this.track(() => this.drain()); } track(work: () => Promise<void>) { const noted = work().finally(() => { this.open.delete(noted); }); this.open.add(noted); } async drain() { if (this.busy) { this.again = true; return; } this.busy = true; await read(); this.busy = false; } }",
      },
      {
        name: "another name for a function that keeps to one run",
        code: "async function poll() { if (busy) return; busy = true; await read(); busy = false; } const run = poll; setInterval(run, 1000);",
      },
    ],
    invalid: [
      {
        name: "work without a mark that is handed to a function that notes it, after work that has one",
        code: "class Loop { start() { setInterval(() => { this.track(() => this.drain()); this.track(() => this.poll()); }, 1000); } track(work: () => Promise<void>) { const noted = work().finally(() => { this.open.delete(noted); }); this.open.add(noted); } async drain() { if (this.busy) return; this.busy = true; await read(); this.busy = false; } async poll() { await read(); } }",
        errors: [{ messageId: "overlaps" }],
      },
      {
        name: "a mark that is set after the wait",
        code: "let busy = false; setInterval(async () => { if (busy) return; await poll(); busy = true; }, 1000);",
        errors: [{ messageId: "overlaps" }],
      },
      {
        name: "a mark that another callback sets",
        code: "let busy = false; setInterval(async () => { if (busy) return; later(() => { busy = true; }); await poll(); }, 1000);",
        errors: [{ messageId: "overlaps" }],
      },
      {
        name: "a mark that only one branch sets",
        code: "let busy = false; setInterval(async () => { if (busy) return; if (late) { busy = true; } await poll(); }, 1000);",
        errors: [{ messageId: "overlaps" }],
      },
      {
        name: "another name for the function",
        code: "async function poll() { await read(); } const run = poll; setInterval(run, 1000);",
        errors: [{ messageId: "overlaps" }],
      },
      {
        name: "a function of the caller that gives a promise",
        code: "function keep(poll: () => Promise<void>) { setInterval(poll, 1000); }",
        errors: [{ messageId: "overlaps" }],
      },
      {
        name: "a function of the same name elsewhere in the module",
        code: "async function poll() { await read(); } function other() { const poll = () => {}; poll(); } setInterval(poll, 1000);",
        errors: [{ messageId: "overlaps" }],
      },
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
