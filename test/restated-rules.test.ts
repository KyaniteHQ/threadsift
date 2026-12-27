import assert from "node:assert/strict";

import { it } from "vitest";

import { restatedLists } from "../tools/restated-lists.ts";
import { sourceFile } from "../tools/source-scope.ts";
import { unevenStateWrites } from "../tools/state-writes.ts";

const FONTS = sourceFile(
  "a.ts",
  'export const FONT_FILES = ["/serif.woff2", "/sans.woff2", "/mono.woff2"];',
);

it("refuses a list of paths that another file writes again without one member", () => {
  const copy = sourceFile(
    "b.ts",
    '\nconst PRELOADED = new Set([\n  "/sans.woff2",\n  "/mono.woff2",\n]);',
  );

  assert.deepEqual(restatedLists([FONTS, copy]), [
    "b.ts:2: this list repeats /sans.woff2, /mono.woff2 of the list at a.ts:1, and the two drift apart: export one of them and read it in both places",
  ]);
});

it("refuses the copy in each form that a list can take", () => {
  for (const copy of [
    'const isFont = (path) => path === "/sans.woff2" || path === "/mono.woff2";',
    'const SIZES = { "/sans.woff2": 1, "/mono.woff2": 2 };',
    'const SIZES = new Map([["/sans.woff2", 1], ["/mono.woff2", 2]]);',
    "switch (path) { case '/sans.woff2': case '/mono.woff2': load(); }",
    String.raw`const FONT = /^(?:\/sans\.woff2|\/mono\.woff2)$/u;`,
    'const MORE = [...ICONS, "/sans.woff2", other, "/mono.woff2"];',
    'type Font = "/sans.woff2" | "/mono.woff2";',
    'const SANS = "/sans.woff2"; const MONO = "/mono.woff2"; const PRELOADED = [SANS, MONO];',
    'const SANS = "/sans.woff2"; const isFont = (path) => path === SANS || path === "/mono.woff2";',
  ]) {
    assert.equal(restatedLists([FONTS, sourceFile("b.ts", copy)]).length, 1, copy);
  }
});

it("fails when it finds nothing to compare", () => {
  const empty = [sourceFile("a.ts", "export const ONE = 1;")];

  assert.throws(() => restatedLists(empty), /none was compared/u);
  assert.throws(() => unevenStateWrites(empty), /none was compared/u);
});

it("refuses a second list of the same words, also without one of them", () => {
  const scopes = 'export const SCOPES = ["read", "add", "digest", "delete", "reddit"] as const;';

  for (const [first, second] of [
    [scopes, 'const GRANTED = new Set(["read", "add", "digest", "delete", "reddit"]);'],
    [scopes, 'const GRANTED = z.enum(["add", "read", "digest", "delete"]);'],
    [scopes, 'const LABELS = ["read", "add", "digest", "delete", "reddit", "backup"];'],
    [
      'const SIZES = ["small", "medium", "large"];',
      'const LARGE = "large"; const ALL = ["small", "medium", LARGE];',
    ],
  ] as const) {
    const lists = [FONTS, sourceFile("b.ts", first), sourceFile("c.ts", second)];

    assert.equal(restatedLists(lists).length, 1, second);
  }
});

it("accepts words in an order of their own, a part of a list, and a short list", () => {
  assert.deepEqual(
    restatedLists([
      FONTS,
      sourceFile(
        "b.ts",
        'const KINDS = ["item", "topic", "index", "log"]; const PAIR = ["on", "off"];',
      ),
      sourceFile("c.ts", 'const QUEUE_ORDER = ["log", "item", "index", "topic"];'),
      sourceFile("d.ts", 'const SHOWN = ["item", "topic"]; const SWITCH = ["on", "off"];'),
      sourceFile("e.ts", 'const FOUND = ["item", "topic", "missing"];'),
    ]),
    [],
  );
});

it("accepts a list built from the first one, one shared member, and lists of plain words", () => {
  assert.deepEqual(
    restatedLists([
      FONTS,
      sourceFile("b.ts", 'const MORE = [...FONT_FILES, "/icons.woff2"];'),
      sourceFile("c.ts", 'const FIRST = ["/serif.woff2", "/logo.svg"];'),
      sourceFile(
        "d.ts",
        'const STATES = ["waiting", "running"]; const OPEN = ["waiting", "running"];',
      ),
    ]),
    [],
  );
});

const move = (path: string, columns: string) =>
  sourceFile(path, `db\n  .update(exports)\n  .set({ ${columns} })\n  .where(open);`);

const FULL = 'state: "expired", updatedAt: now(at, [1, 2]), key: null';

it("refuses a second module that moves a row to a state and leaves out a column", () => {
  assert.deepEqual(
    unevenStateWrites([move("a.ts", FULL), move("b.ts", 'state: "expired", updatedAt: at')]),
    [
      'b.ts:2: this write moves exports to "expired" without key, which a.ts:2 sets for the same move. Let one module make this move, and call it from both places',
    ],
  );
});

it("reads the columns of a move from a constant and from a spread", () => {
  for (const text of [
    'const CLOSED = { state: "expired", updatedAt: at } as const; db.update(exports).set(CLOSED);',
    'const CLOSED = { updatedAt: at }; db.update(exports).set({ ...CLOSED, state: "expired" });',
    'const EXPIRED = "expired"; db.update(exports).set({ state: EXPIRED, updatedAt: at });',
  ]) {
    assert.equal(unevenStateWrites([move("a.ts", FULL), sourceFile("b.ts", text)]).length, 1, text);
  }
});

it("judges a second move of one module, the last value of a column, and the scope of a constant", () => {
  for (const text of [
    'db.update(runs).set({ state: "held", note }); db.update(runs).set({ state: "held" });',
    'const CLOSED = { state: "held", note }; const early = () => db.update(runs).set({ state: "held" }); db.update(runs).set(CLOSED);',
    'db.update(runs).set({ state: "held", note }); db.update(runs).set({ state: "open", ...{ state: "held" } });',
    'function stop() { const next = "held"; db.update(runs).set({ state: next, note }); } function go() { const next = "held"; db.update(runs).set({ state: next }); }',
    'db.update(runs).set({ runState: "held", note }); db.update(runs).set({ runState: "held" });',
  ]) {
    assert.equal(unevenStateWrites([sourceFile("a.ts", text)]).length, 1, text);
  }
});

it("keeps apart two constants of one name, and two values that one row gives a column", () => {
  assert.deepEqual(
    unevenStateWrites([
      sourceFile(
        "a.ts",
        'function stop() { const next = "held"; db.update(runs).set({ state: next, note }); } function go() { const next = "open"; db.update(runs).set({ state: next }); }',
      ),
      sourceFile("b.ts", 'db.update(runs).set({ ...{ state: "held" }, state: "open" });'),
    ]),
    [],
  );
});

it("accepts equal moves, moves to different states, and moves built on one constant", () => {
  assert.deepEqual(
    unevenStateWrites([
      move("a.ts", FULL),
      move("b.ts", 'updatedAt: at, key: null, state: "expired"'),
      move("c.ts", 'state: "failed", failure: reason'),
      sourceFile(
        "d.ts",
        'const HELD = { state: "held", at } as const; db.update(runs).set({ ...HELD, note }); db.update(runs).set(HELD);',
      ),
    ]),
    [],
  );
});
