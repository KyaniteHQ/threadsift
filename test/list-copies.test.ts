import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { newerCopy, withCopy, withKnown, withOpened } from "../web/src/store/list-state.ts";
import { NO_SEARCH, idsOf, itemOf, ready, readyOf } from "./list-fixtures.ts";

const NEW = itemOf(5, 500);
const OPENED = { ...NEW, opened: true };
const EDITED = { ...NEW, revision: 1, title: "Edited" };
const OTHER = itemOf(4, 400);

describe("one rule decides which copy of an Item the tab keeps", () => {
  it("takes the higher Item revision, whichever came first", () => {
    assert.deepEqual(newerCopy(NEW, EDITED), EDITED);
    assert.deepEqual(newerCopy(EDITED, NEW), EDITED);
  });

  it("keeps why a search found the Item, which only the search knows", () => {
    const match = { kind: "note", text: "Borrowed" } as const;

    assert.deepEqual(newerCopy({ ...NEW, match }, EDITED), { ...EDITED, match });
  });

  it("never makes an opened Item new again", () => {
    assert.deepEqual(newerCopy(OPENED, EDITED), { ...EDITED, opened: true });
    assert.deepEqual(newerCopy(EDITED, OPENED), { ...EDITED, opened: true });
    assert.deepEqual(readyOf(withKnown(ready([OPENED], null), NEW)).items, [OPENED]);
  });
});

it("an Item opened from To read keeps its place until the list is read again", () => {
  const list = ready([NEW, OTHER], null, { ...NO_SEARCH, view: "to-read" });
  const opened = readyOf(withOpened(list, NEW.id));

  assert.deepEqual(opened.items, [OPENED, OTHER]);
  assert.deepEqual(idsOf(withCopy(opened, EDITED)), [5, 4]);
});
