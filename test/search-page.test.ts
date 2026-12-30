import { expect, test } from "vitest";

import { filtersOf, listQueryOf } from "../web/src/base/filters.ts";
import { itemsHeadText } from "../web/src/frame/head-label.ts";
import { loaded } from "../web/src/store/list-answers.ts";
import { COUNTS, itemOf, NO_SEARCH, readyOf } from "./list-fixtures.ts";

const asked = (address: string) => listQueryOf(filtersOf(address), "posted-newest");

const head = (rows: number, close: boolean): string => {
  const answer = {
    items: Array.from({ length: rows }, (_, id) => itemOf(id + 1, 0)),
    next: null,
    counts: COUNTS,
    search: { close, words: ["ups"], places: [] },
    filters: { ...NO_SEARCH, q: "ups" },
  };

  return itemsHeadText(readyOf(loaded({ status: "loading", known: [] }, answer, [])));
};

test("a search asks for opened Items too, whatever view the address names", () => {
  expect(asked("?q=ups&topic=power")).toMatchObject({ view: "all", q: "ups", topic: "power" });
  expect(asked("?q=ups").sort).toBe("saved-newest");
  expect(asked("?q=%20")).toMatchObject({ view: "to-read", sort: "posted-newest" });
});

test("the page says when a search shows only close matches or only the best ones", () => {
  expect(head(3, false)).toBe("3 of 3 items matching “ups”");
  expect(head(2, false)).toBe("The 2 best matches");
  expect(head(2, true)).toBe("Nothing matches all of these words. These are close.");
});
