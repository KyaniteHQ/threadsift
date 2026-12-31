import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import { filtersOf, listedBy } from "../web/src/base/filters.ts";
import { resultsName } from "../web/src/library/List.tsx";
import { RowMatch } from "../web/src/library/RowMatch.tsx";
import { itemOf } from "./list-fixtures.ts";

const asked = (address: string) => listedBy(filtersOf(address));

test("a search asks for the whole library, whatever topic was chosen", () => {
  expect(asked("?q=ups&topic=power")).toEqual({ q: "ups", topic: null });
  expect(asked("?q=%20&topic=power")).toMatchObject({ topic: "power" });
});

test("the results say when they are only close matches or none", () => {
  const items = [itemOf(1, 0)];
  const search = { close: false, words: ["ups"] };

  expect(resultsName({ items, search: null })).toBeNull();
  expect(resultsName({ items, search })).toBe("Best matches");
  expect(resultsName({ items, search: { ...search, close: true } })).toBe("Close matches");
  expect(resultsName({ items: [], search })).toBe("No matches");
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
  expect(row("Restore safely")).toMatch(/<mark[^>]*>SQLite<\/mark>/u);
  expect(row(title)).toBe("");
});
