import { RuleTester } from "oxlint/plugins-dev";
import { it } from "vitest";

import { lateStateWriteRule } from "../tools/oxlint/threadsift/rules/late-state-write.ts";

RuleTester.describe = (_name, run) => {
  run();
};
RuleTester.it = (name, run) => {
  it(name, run);
};

const inMethod = (body: string): string => `class Feed { async load() { ${body} } }`;
const inFunction = (body: string): string =>
  `let seen = 0; let stopped = false; async function load() { ${body} }`;

new RuleTester({ languageOptions: { sourceType: "module", parserOptions: { lang: "ts" } } }).run(
  "late-state-write",
  lateStateWriteRule,
  {
    valid: [
      { name: "a write before the wait", code: inMethod("this.rows = []; await read();") },
      {
        name: "a look at the state after the wait",
        code: inMethod("const rows = await read(); if (this.closed) return; this.rows = rows;"),
      },
      {
        name: "a value made from the current one",
        code: inFunction("const next = await read(); seen = Math.max(seen, next);"),
      },
      {
        name: "a reset at the end",
        code: inMethod("this.running = true; await read(); this.running = false;"),
      },
      {
        name: "a variable of the function itself",
        code: "async function load() { let rows = []; rows = await read(); return rows; }",
      },
      {
        name: "a wait on a branch that leaves",
        code: inMethod("if (this.done) { await read(); return; } this.done = true;"),
      },
      {
        name: "a continuation that looks again",
        code: inFunction("read().then((next) => { if (!stopped) seen = next; });"),
      },
    ],
    invalid: [
      {
        name: "a field set from the answer",
        code: inMethod("this.rows = await read();"),
        errors: [{ messageId: "late" }],
      },
      {
        name: "a look that came before the wait",
        code: inMethod("if (this.closed) return; const rows = await read(); this.rows = rows;"),
        errors: [{ messageId: "late" }],
      },
      {
        name: "an outer variable set in a continuation",
        code: inFunction("read().then((next) => { seen = next; });"),
        errors: [{ messageId: "late" }],
      },
      {
        name: "a private field after a wait in a loop",
        code: "class Feed { #at = 0; async run() { for (;;) { await read(); this.#at = 4; } } }",
        errors: [{ messageId: "late" }],
      },
    ],
  },
);
