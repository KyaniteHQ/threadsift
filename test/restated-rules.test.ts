import assert from "node:assert/strict";

import { it } from "vitest";

import { restatedLists } from "../tools/restated-lists.ts";
import { unevenStateWrites } from "../tools/state-writes.ts";

const source = (path: string, text: string) => ({ path, text });

const FONTS = source(
  "a.ts",
  'export const FONT_FILES = ["/serif.woff2", "/sans.woff2", "/mono.woff2"];',
);

it("refuses a list of paths that another file writes again without one member", () => {
  const copy = source(
    "b.ts",
    '\nconst PRELOADED = new Set([\n  "/sans.woff2",\n  "/mono.woff2",\n]);',
  );

  assert.deepEqual(restatedLists([FONTS, copy]), [
    "b.ts:2: this list repeats /sans.woff2, /mono.woff2 of the list at a.ts:1, and the two drift apart: export one of them and read it in both places",
  ]);
});

it("accepts a list built from the first one, one shared member, and lists of plain words", () => {
  assert.deepEqual(
    restatedLists([
      FONTS,
      source("b.ts", 'const MORE = [...FONT_FILES, "/icons.woff2"];'),
      source("c.ts", 'const FIRST = ["/serif.woff2", "/logo.svg"];'),
      source("d.ts", 'const STATES = ["waiting", "running"]; const OPEN = ["waiting", "running"];'),
    ]),
    [],
  );
});

const move = (path: string, columns: string) =>
  source(path, `db\n  .update(exports)\n  .set({ ${columns} })\n  .where(open);`);

const FULL = 'state: "expired", updatedAt: now(at, [1, 2]), key: null';

it("refuses a second module that moves a row to a state and leaves out a column", () => {
  assert.deepEqual(
    unevenStateWrites([move("a.ts", FULL), move("b.ts", 'state: "expired", updatedAt: at')]),
    [
      'b.ts:2: this write moves exports to "expired" without key, which a.ts:2 sets for the same move. Let one module make this move, and call it from both places',
    ],
  );
});

it("accepts equal moves, moves to different states, and two moves of one module", () => {
  assert.deepEqual(
    unevenStateWrites([
      move("a.ts", FULL),
      move("b.ts", 'updatedAt: at, key: null, state: "expired"'),
      move("c.ts", 'state: "failed", failure: reason'),
      source(
        "d.ts",
        'db.update(runs).set({ state: "held", note }); db.update(runs).set({ state: "held" });',
      ),
    ]),
    [],
  );
});
