import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { queryOf } from "../web/src/filters.ts";
import type { ListQuery } from "../web/src/filters.ts";
import { itemsHeadText } from "../web/src/head-label.ts";
import { createItemWrites } from "../web/src/item-writes.ts";
import { appended, loaded } from "../web/src/list-answers.ts";
import {
  drawnRows,
  hasRows,
  joinsUnloaded,
  newerCopy,
  standingStill,
  withCopy,
  withKnown,
  withoutHidden,
} from "../web/src/list-state.ts";
import type { Ready } from "../web/src/list-state.ts";
import { COUNTS, NO_SEARCH, idsOf, itemOf, ready, readyOf, since } from "./list-fixtures.ts";

const TO_READ: ListQuery = { ...NO_SEARCH, view: "to-read" };
const STARTED: ListQuery = { ...NO_SEARCH, view: "started" };

const UNREAD = itemOf(5, 500);
const HALF = { ...UNREAD, readingProgress: 50 };
const READ = { ...HALF, revision: 1, readToEnd: true };
const OTHER = itemOf(4, 400);

const drawnIds = (list: Readonly<Ready>) => drawnRows(list).map(({ id }) => id);

describe("one rule decides which copy of an Item the tab keeps", () => {
  it("takes the higher Item revision, whoever brings it", () => {
    for (const origin of ["read", "outdated-read", "write"] as const) {
      assert.equal(newerCopy(HALF, READ, origin), READ);
      assert.equal(newerCopy(READ, HALF, origin), READ);
    }
  });

  it("takes the answer to the write sent last at the same revision, and ignores an earlier one", () => {
    const writes = createItemWrites();
    const first = writes.leave(5);
    const second = writes.leave(5);

    assert.equal(writes.settle(second, "answered"), "write");
    assert.equal(writes.settle(first, "answered"), "outdated-read");
    assert.equal(newerCopy(HALF, UNREAD, "write"), UNREAD);
    assert.deepEqual(newerCopy(HALF, { ...UNREAD, title: "Later" }, "outdated-read"), {
      ...HALF,
      title: "Later",
    });
  });

  it("lets a lost write leave the next answer its turn", () => {
    const writes = createItemWrites();
    const first = writes.leave(5);

    writes.settle(writes.leave(5), "lost");
    assert.equal(writes.settle(first, "answered"), "write");
  });

  it("takes a read at the same revision only when no write ran since it began", () => {
    const writes = createItemWrites();
    const calm = writes.since();

    assert.equal(calm(5), false);

    const write = writes.leave(5);
    const during = writes.since();

    assert.equal(calm(5), true);
    assert.equal(during(5), true);
    writes.settle(write, "answered");
    assert.equal(during(5), true);
    assert.equal(writes.since()(5), false);
    assert.equal(during(4), false);
  });

  it("holds for the rows of a list read and of a page read", () => {
    const answer = { items: [HALF, OTHER], counts: COUNTS, next: null, filters: NO_SEARCH };
    const row = (held: typeof READ, ...written: ReadonlyArray<number>) => {
      const list = ready([held], null);

      return readyOf(loaded(list, answer, since(list, ...written))).items[0];
    };
    const paged = (held: typeof READ) => {
      const list = { ...ready([OTHER], "400.4"), known: [OTHER, held] };
      const position = { query: queryOf(NO_SEARCH), cursor: "400.4" };

      return readyOf(appended(list, { items: [HALF], next: null }, position, since(list))).items[1];
    };

    assert.deepEqual(row(READ), READ);
    assert.deepEqual(row({ ...READ, revision: 0 }), HALF);
    assert.deepEqual(row({ ...READ, revision: 0 }, 5), { ...READ, revision: 0 });
    assert.deepEqual(paged(READ), READ);
    assert.deepEqual(paged({ ...READ, revision: 0 }), HALF);
  });

  it("keeps the status a poll read for an Item outside the rows when an older page that holds it arrives", () => {
    const stored = itemOf(3, 300);
    const processing = { ...stored, status: "processing", reason: null, retry: null } as const;
    const list = ready([UNREAD, OTHER], "400.4", NO_SEARCH);
    const asking = { ...list, known: [...list.known, processing] };
    const polled = withCopy(asking, stored, "read");
    const next = appended(
      polled,
      { items: [processing], next: null },
      { query: queryOf(NO_SEARCH), cursor: "400.4" },
      since(asking),
    );

    assert.equal(polled.known.find((item) => item.id === 3)?.status, "ready");
    assert.equal(readyOf(next).items[2]?.status, "ready");
    assert.equal(next.known.find((item) => item.id === 3)?.status, "ready");
  });
});

describe("a View draws the loaded rows that fit it and those that stand still", () => {
  it("drops a row that no longer fits, but keeps its place for a row whose dot was pressed here", () => {
    const list = ready([UNREAD, OTHER], null, TO_READ);
    const marked = readyOf(withCopy(list, READ, "write"));
    const pressed = readyOf(withCopy(standingStill(list, 5), READ, "write"));

    assert.deepEqual(drawnIds(marked), [4]);
    assert.deepEqual(drawnIds(pressed), [5, 4]);
    assert.deepEqual(idsOf(marked), [5, 4]);
    assert.deepEqual(
      drawnIds(readyOf(withCopy(ready([UNREAD], null, STARTED), HALF, "write"))),
      [5],
    );
  });

  it("lets the next read of the first page end the standing still", () => {
    const list = readyOf(
      withCopy(standingStill(ready([UNREAD, OTHER], null, TO_READ), 5), READ, "write"),
    );
    const answer = { items: [UNREAD, OTHER], counts: COUNTS, next: null, filters: TO_READ };

    assert.deepEqual(drawnIds(readyOf(loaded(list, answer, since(list)))), [4]);
  });

  it("keeps a marked Item out when a further page still holds its older copy", () => {
    const list = { ...ready([OTHER], "400.4", TO_READ), known: [OTHER, { ...READ, id: 3 }] };
    const page = { items: [{ ...UNREAD, id: 3 }, itemOf(2, 200)], next: "200.2" };
    const position = { query: queryOf(TO_READ), cursor: "400.4" };
    const more = readyOf(appended(list, page, position, since(list)));

    assert.deepEqual(drawnIds(more), [4, 2]);
    assert.deepEqual(idsOf(more), [4, 3, 2]);
  });

  it("is empty when no loaded row is drawn and no page follows", () => {
    assert.equal(hasRows(ready([READ], null, TO_READ)), false);
    assert.equal(hasRows(ready([READ], "500.5", TO_READ)), true);
    assert.equal(hasRows(ready([READ], null)), true);
  });

  it("leaves out the Items on the shelf, which make the list no empty result", () => {
    const list = ready([UNREAD, OTHER], null, TO_READ);
    const all = { ...list, undrawn: [5, 4] };

    assert.deepEqual(drawnIds({ ...list, undrawn: [5] }), [4]);
    assert.deepEqual(drawnIds(all), []);
    assert.equal(hasRows(all), true);
    assert.equal(itemsHeadText(all), "2 of 3 items");
  });

  it("inserts a row without a read only when it fits", () => {
    const added = itemOf(9, 900);

    assert.deepEqual(idsOf(withKnown(ready([OTHER], null, TO_READ), added, "new")), [9, 4]);
    assert.deepEqual(idsOf(withKnown(ready([OTHER], null, STARTED), added, "new")), [4]);
  });

  it("asks for a read when a change brings in an Item that is not loaded", () => {
    const apart = { ...ready([OTHER], null, STARTED), known: [OTHER, UNREAD] };

    assert.equal(joinsUnloaded(apart, UNREAD, HALF), true);
    assert.equal(joinsUnloaded(apart, HALF, { ...HALF, readingProgress: 60 }), false);
    assert.equal(joinsUnloaded(apart, HALF, READ), false);
    assert.equal(joinsUnloaded({ ...apart, items: [OTHER, UNREAD] }, UNREAD, HALF), false);
    assert.equal(joinsUnloaded({ ...apart, filters: NO_SEARCH }, UNREAD, HALF), false);
  });
});

describe("a hidden Item leaves the rows, and the list keeps it", () => {
  it("draws the other rows only", () => {
    const list = ready([UNREAD, OTHER], null);
    const visible = withoutHidden(list, (id) => id === 5);

    assert.deepEqual(idsOf(visible), [4]);
    assert.deepEqual(idsOf(list), [5, 4]);
    assert.equal(
      withoutHidden(list, () => false),
      list,
    );
  });
});
