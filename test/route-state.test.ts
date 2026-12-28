import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { addressesOf, drawn, leave, open, openTab, travel } from "./route-history.ts";
import type { Tab } from "./route-history.ts";

const here = ({ state }: Tab): string => state.address;

describe("an Item keeps the address its reading started from", () => {
  it("goes back to the page and filters where the reading started, past Related Items", () => {
    const reading = open(open(openTab("/highlights?q=red"), "/items/3?highlight=1"), "/items/4");

    assert.deepEqual(addressesOf(leave(reading)), [
      "/highlights?q=red",
      "/items/3?highlight=1",
      "/items/4",
      "/highlights?q=red",
    ]);
    assert.equal(here(travel(leave(reading), -1)), "/items/4");
    assert.equal(here(leave(drawn(travel(leave(reading), -1)))), "/highlights?q=red");
  });

  it("leads to the Library from a direct link and from an entry that names no page to go back to", () => {
    assert.equal(here(leave(openTab("/items/4"))), "/");
    assert.equal(here(leave(openTab("/?refreshed=4"))), "/");
    assert.equal(here(leave(openTab("/items/4", "/items/2"))), "/");
    assert.equal(here(leave(openTab("/items/4", "//evil.example"))), "/");
  });
});
