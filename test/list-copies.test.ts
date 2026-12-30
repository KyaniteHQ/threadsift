import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { newerCopy } from "../web/src/store/known-items.ts";
import { rowsOf } from "../web/src/store/list-state.ts";
import { itemOf } from "./list-fixtures.ts";

const NEW = itemOf(5, 500);
const OPENED = { ...NEW, opened: true };
const EDITED = { ...NEW, revision: 1, title: "Edited" };
const OTHER = itemOf(4, 400);

describe("one rule decides which copy of an Item the tab keeps", () => {
  it("takes the higher Item revision, whichever came first", () => {
    assert.deepEqual(newerCopy(NEW, EDITED), EDITED);
    assert.deepEqual(newerCopy(EDITED, NEW), EDITED);
  });

  it("never makes an opened Item new again", () => {
    assert.deepEqual(newerCopy(OPENED, EDITED), { ...EDITED, opened: true });
    assert.deepEqual(newerCopy(EDITED, OPENED), { ...EDITED, opened: true });
  });
});

it("a list shows the kept copy of each Item once, with why this search found it", () => {
  const match = { kind: "note", text: "Borrowed" } as const;
  const pages = [{ items: [{ ...NEW, match }, OTHER] }, { items: [OTHER] }];

  assert.deepEqual(rowsOf(pages, [EDITED]), [{ ...EDITED, match }, OTHER]);
});
