import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ItemSchema } from "../src/core/contract/item-wire.ts";
import { itemNotice } from "../web/src/paste-card.ts";
import { itemOf } from "./list-fixtures.ts";

const refreshed = (title: string | null) =>
  ItemSchema.parse({
    ...itemOf(1, 100),
    title,
    shownTitle: title,
    fetch: "network",
    retry: "paste",
  });

describe("the note of an Item that holds content after a refresh that could not reach the site", () => {
  it("names the kept title only for an Item that has one, and what failed for an Item without a title", () => {
    assert.equal(
      itemNotice(refreshed("Saved title")),
      "Couldn’t read a new title. Kept the saved one.",
    );
    assert.equal(itemNotice(refreshed(null)), "Couldn’t reach the website");
  });
});
