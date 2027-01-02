import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import { filtersOf, listQueryOf } from "../web/src/base/filters.ts";
import { itemsHeadText } from "../web/src/frame/head-label.ts";
import { RowHighlight } from "../web/src/library/ItemRowLines.tsx";
import { RowMatch } from "../web/src/library/RowMatch.tsx";
import { COUNTS, itemOf, NO_SEARCH, ready } from "./list-fixtures.ts";

const asked = (address: string) => listQueryOf(filtersOf(address), "posted-newest");

const head = (matches: number, close: boolean): string => {
  const list = ready([itemOf(1, 0), itemOf(2, 0)], null, { ...NO_SEARCH, q: "ups" });

  return itemsHeadText({
    ...list,
    counts: { ...COUNTS, sources: [{ key: "x", count: matches }] },
    search: { close, words: ["ups"] },
  });
};

test("a search asks for opened Items too, whatever view the address names", () => {
  expect(asked("?q=ups&topic=power")).toMatchObject({ view: "all", q: "ups", topic: "power" });
  expect(asked("?q=ups").sort).toBe("saved-newest");
  expect(asked("?q=ups&view=to-read").view).toBe("all");
  expect(asked("?q=%20")).toMatchObject({ view: "all", sort: "posted-newest" });
  expect(asked("?q=%20&view=to-read").view).toBe("to-read");
});

const highlightRow = (highlightLine: string): string =>
  renderToStaticMarkup(createElement(RowHighlight, { item: { ...itemOf(1, 0), highlightLine } }));

test("the page says when a search shows only close matches or only the best ones", () => {
  expect(head(50, false)).toBe("2 of 3 items matching “ups”");
  expect(head(51, false)).toBe("The 50 best matches");
  expect(head(2, true)).toBe("Nothing matches all of these words. These are close.");
});

test("a row names the original title that matched when it shows the title of the Digest", () => {
  const title = "Restore a SQLite backup";
  const row = (shownTitle: string) =>
    renderToStaticMarkup(
      createElement(RowMatch, {
        item: { ...itemOf(1, 0), title, shownTitle, match: { kind: "title", text: title } },
        words: ["restore", "sqlite"],
      }),
    );

  expect(row("Restore safely")).toContain("In the original title:");
  expect(row("Restore safely")).toContain("<mark>SQLite</mark>");
  expect(row(title)).toBe("");
});

test("a row leaves out the placeholder of a picture and keeps the words around it apart", () => {
  const match = renderToStaticMarkup(
    createElement(RowMatch, {
      item: { ...itemOf(1, 0), match: { kind: "highlight", text: "\uFFFCred\uFFFCzebra" } },
      words: ["zebra"],
    }),
  );

  expect(highlightRow("Before\uFFFCafter")).toContain("<q>Before after</q>");
  expect(highlightRow("\uFFFC")).toMatch(/<q><span class="quote-pic">.*aria-label="Image"/u);
  expect(match).toContain("red <mark>zebra</mark>");
  expect(highlightRow("\uFFFC") + match).not.toContain("\uFFFC");
});
