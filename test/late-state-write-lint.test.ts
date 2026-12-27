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
        name: "a current value of a shared object",
        code: "const state = { n: 0 }; async function run() { const n = await read(); state.n = Math.max(state.n, n); }",
      },
      {
        name: "a look at the state through a name for this",
        code: inMethod(
          "const self = this; const rows = await read(); if (self.closed) return; self.rows = rows;",
        ),
      },
      {
        name: "a look that was put in a constant after the wait",
        code: inMethod(
          "const rows = await read(); const closed = this.closed; if (closed) return; this.rows = rows;",
        ),
      },
      {
        name: "a look at a signal after the wait",
        code: inMethod(
          "const signal = AbortSignal.any([this.stop.signal]); const row = await read(); if (signal.aborted) return; this.rows.add(row);",
        ),
      },
      {
        name: "an entry that is taken away at the end",
        code: inMethod("this.open.add(1); await read(); this.open.delete(1);"),
      },
      {
        name: "a list of the function that its callbacks fill",
        code: "async function load(ids) { const rows = []; await Promise.all(ids.map(async (id) => { const row = await read(id); rows.push(row); })); return rows; }",
      },
      {
        name: "a count that goes on from the current one",
        code: inMethod("await read(); this.counts.set(1, (this.counts.get(1) ?? 0) + 1);"),
      },
      {
        name: "a method that sets a field after a look",
        code: "class Feed { change(next) { this.view = next; } async load() { const next = await read(); if (this.closed) return; this.change(next); } }",
      },
      {
        name: "a method that sets no field",
        code: "class Feed { tell(next) { send(next); } async load() { const next = await read(); this.tell(next); } }",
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
        name: "a field of another name for this",
        code: inMethod("const self = this; self.rows = await read();"),
        errors: [{ messageId: "late" }],
      },
      {
        name: "a field of another name for a shared object",
        code: "const state = { seen: 0 }; const same = state; async function load() { const mine = same; mine.seen = await read(); }",
        errors: [{ messageId: "late" }],
      },
      {
        name: "a current value in a constant that is only logged",
        code: inMethod(
          "const rows = await read(); const before = this.rows; log(before); this.rows = rows;",
        ),
        errors: [{ messageId: "late" }],
      },
      {
        name: "an entry added after the wait",
        code: inMethod("const row = await read(); this.rows.push(row);"),
        errors: [{ messageId: "late" }],
      },
      {
        name: "an entry of the answer itself",
        code: inMethod("this.rows.set(1, await read());"),
        errors: [{ messageId: "late" }],
      },
      {
        name: "fields that Object.assign sets",
        code: inMethod("const rows = await read(); Object.assign(this, { rows });"),
        errors: [{ messageId: "late" }],
      },
      {
        name: "a method that sets a field after the wait",
        code: "class Feed { change(next) { this.view = { ...this.view, ...next }; } async load() { const next = await read(); this.change({ next }); } }",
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
