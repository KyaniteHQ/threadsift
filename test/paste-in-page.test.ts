import assert from "node:assert/strict";

import { describe, it, vi, onTestFinished } from "vitest";

import { FETCH_DEADLINE_MS } from "../src/core/contract/request-waits.ts";
import { useSave } from "../web/src/store/library-upkeep.ts";
import { loaded } from "../web/src/store/list-answers.ts";
import type { Reads } from "../web/src/store/list-state.ts";
import { answering, drawnHook } from "./hook-page.ts";
import { NO_SEARCH, COUNTS, itemOf, ready, readyOf } from "./list-fixtures.ts";
import { reactPage } from "./react-page.ts";

const page = reactPage();

describe("a link pasted in the web app", () => {
  it("waits longer than the server may take for a slow page, then reads the list again", async (t) => {
    const reload = vi.fn<() => void>();
    const signal = new AbortController().signal;
    const reads: Reads = {
      more: () => true,
      reload,
      refresh: () => {},
      restated: () => {},
      ticket: { take: () => signal, current: () => signal },
      writes: {
        leave: (id) => ({ id, number: 1 }),
        settle: () => "write",
        since: () => () => false,
        quiet: () => Promise.resolve(),
      },
    };
    const timeout = vi.spyOn(AbortSignal, "timeout");

    answering(t, () => Response.json({ item: itemOf(9, 900), url: "/item/9" }, { status: 201 }));

    const { form, close } = await drawnHook(page, () => useSave(reads, () => {}));
    onTestFinished(close);
    const saved = await form()({ kind: "paste", url: "https://example.com/slow" });

    assert.equal(saved.kind, "item");
    assert.equal(timeout.mock.calls.length, 1);
    assert.ok(Number(timeout.mock.calls[0]?.[0]) > FETCH_DEADLINE_MS);
    assert.equal(reload.mock.calls.length, 1);
  });
});

it("a list that was asked for before a read mark does not take the mark away", () => {
  const unread = itemOf(5, 500);
  const read = { ...unread, readToEnd: true, readingProgress: 100 };
  const since = { known: [unread], written: () => true };
  const answer = { items: [unread], counts: COUNTS, next: null, filters: NO_SEARCH };

  const [shown] = readyOf(loaded(ready([read], null), answer, since)).items;

  assert.equal(shown?.readToEnd, true);
});
