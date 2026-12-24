import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { queryOf } from "../web/src/filters.ts";
import type { ListState } from "../web/src/list-state.ts";
import { NO_READING, readingAfter, stepsOf, survivorOf } from "../web/src/reading-order.ts";
import type { Reading } from "../web/src/reading-order.ts";
import { NO_SEARCH, OLDEST, itemOf, ready } from "./list-fixtures.ts";

const A = itemOf(1, 900);
const B = itemOf(2, 800);
const C = itemOf(3, 700);
const D = itemOf(4, 600);
const NEW = itemOf(5, 500);

const QUERY = queryOf(NO_SEARCH);

const openedFrom = (back: string | null, id: number, list: ListState): Reading =>
  readingAfter(NO_READING, { openId: id, back, query: QUERY }, list);

const opened = (id: number, list: ListState): Reading => openedFrom("/", id, list);

const later = (reading: Reading, id: number, list: ListState): Reading =>
  readingAfter(reading, { openId: id, back: "/", query: QUERY }, list);

const NO_STEPS = { previous: null, next: null };

describe("Previous and Next walk the list as it was when the reading started", () => {
  const list = ready([A, B, C, D], "600.4");
  const reading = opened(B.id, list);

  it("keeps an Item that left the view and skips one that is gone", () => {
    const changed = { ...ready([A, D], null), known: [A, B, D], loadedAt: 1 };

    assert.equal(stepsOf(later(reading, B.id, changed), changed, B.id).next, D.id);
    assert.equal(stepsOf(later(reading, D.id, changed), changed, D.id).previous, B.id);
    assert.equal(survivorOf(reading, changed, C.id), D.id);
  });

  it("offers nothing past either end", () => {
    assert.deepEqual(stepsOf(reading, list, A.id), { previous: null, next: B.id });
    assert.deepEqual(stepsOf(reading, list, D.id), { previous: C.id, next: null });
  });

  it("adds each new Item of a further page once, at the end", () => {
    const further = { ...list, items: [NEW, A, B, C, D], known: [NEW, A, B, C, D], next: null };
    const grown = later(later(reading, B.id, further), B.id, further);

    assert.deepEqual(grown.order?.ids, [A.id, B.id, C.id, D.id, NEW.id]);
  });

  it("stays as it is when the list is read again or sorted differently", () => {
    const again = { ...ready([NEW, D, C, B, A], "x"), loadedAt: 1 };
    const sorted = { ...ready([D, C, B, A], null, OLDEST), loadedAt: 1 };

    assert.deepEqual(later(reading, B.id, again).order?.ids, reading.order?.ids);
    assert.deepEqual(later(reading, B.id, sorted).order?.ids, reading.order?.ids);
  });

  it("does not exist for a direct link, for another page or for an Item the list does not hold", () => {
    for (const none of [
      openedFrom(null, B.id, list),
      openedFrom("/highlights", B.id, list),
      opened(NEW.id, list),
    ]) {
      assert.deepEqual(stepsOf(none, list, B.id), NO_STEPS);
    }

    assert.deepEqual(stepsOf(reading, { ...list, known: [...list.known, NEW] }, NEW.id), NO_STEPS);
  });

  it("is taken from the first list that is loaded after a refresh, and only from that one", () => {
    const waiting = opened(B.id, { status: "loading", known: [] });

    assert.deepEqual(later(waiting, B.id, list).order?.ids, [A.id, B.id, C.id, D.id]);

    const without = later(waiting, B.id, ready([A], "900.1"));

    assert.equal(later(without, B.id, list).order, null);
  });

  it("waits for the list of the filters the reading started from", () => {
    const asked = { ...NO_SEARCH, topic: "x" };
    const at = { openId: B.id, back: "/?topic=x", query: queryOf(asked) };
    const waiting = readingAfter(NO_READING, at, list);

    assert.deepEqual(stepsOf(waiting, list, B.id), NO_STEPS);

    const topic = ready([B, D], null, asked);

    assert.deepEqual(stepsOf(readingAfter(waiting, at, topic), topic, B.id), {
      previous: null,
      next: D.id,
    });
  });

  it("is decided by the Item the reading started with, also when a Related Item is open by then", () => {
    const asked = { ...NO_SEARCH, topic: "x" };
    const at = { openId: B.id, back: "/?topic=x", query: queryOf(asked) };
    const topic = ready([B, D], null, asked);
    const aside = readingAfter(readingAfter(NO_READING, at, list), { ...at, openId: NEW.id }, list);
    const again = readingAfter(readingAfter(aside, { ...at, openId: NEW.id }, topic), at, topic);

    assert.deepEqual(stepsOf(again, topic, B.id), { previous: null, next: D.id });
  });

  it("ends with the reading", () => {
    const closed = readingAfter(reading, { openId: null, back: null, query: QUERY }, list);

    assert.equal(closed.order, null);
    assert.deepEqual(opened(D.id, ready([D], null)).order?.ids, [D.id]);
  });
});
