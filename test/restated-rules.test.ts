import assert from "node:assert/strict";

import { it } from "vitest";

import { restatedLists, sourceFile } from "../tools/restated-lists.ts";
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
  ]) {
    assert.equal(restatedLists([FONTS, sourceFile("b.ts", copy)]).length, 1, copy);
  }
});

it("fails when it finds nothing to compare", () => {
  const empty = [sourceFile("a.ts", "export const ONE = 1;")];

  assert.throws(() => restatedLists(empty), /none was compared/u);
  assert.throws(() => unevenStateWrites(empty), /none was compared/u);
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

it("accepts equal moves, moves to different states, and two moves of one module", () => {
  assert.deepEqual(
    unevenStateWrites([
      move("a.ts", FULL),
      move("b.ts", 'updatedAt: at, key: null, state: "expired"'),
      move("c.ts", 'state: "failed", failure: reason'),
      sourceFile(
        "d.ts",
        'db.update(runs).set({ state: "held", note }); db.update(runs).set({ state: "held" });',
      ),
    ]),
    [],
  );
});
