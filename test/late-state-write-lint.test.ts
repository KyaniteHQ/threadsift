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
        name: "a current value that was put in a constant after the wait",
        code: inMethod(
          "const rows = await read(); const now = this.rows; this.rows = [...now, ...rows];",
        ),
      },
      {
        name: "an object that the caller gave",
        code: "async function load(out) { out.rows = await read(); }",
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
        name: "a sum that was read before the wait",
        code: inFunction("seen += await read();"),
        errors: [{ messageId: "late" }],
      },
      {
        name: "a field of a shared object",
        code: "const state = { seen: 0 }; async function load() { state.seen = await read(); }",
        errors: [{ messageId: "late" }],
      },
      {
        name: "fields taken out of the answer",
        code: inMethod("[this.rows, this.next] = await read();"),
        errors: [{ messageId: "late" }, { messageId: "late" }],
      },
      {
        name: "a look that decides nothing",
        code: inMethod("const rows = await read(); if (this.closed) log(rows); this.rows = rows;"),
        errors: [{ messageId: "late" }],
      },
      {
        name: "a current value that is only logged",
        code: inMethod("const rows = await read(); log(this.rows); this.rows = rows;"),
        errors: [{ messageId: "late" }],
      },
      {
        name: "each answer of a stream",
        code: inMethod("for await (const row of read()) { this.row = row; }"),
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
