import assert from "node:assert/strict";

import { describe, it, vi, onTestFinished } from "vitest";

import { NOW_HEADER } from "../src/core/contract/access-contract.ts";
import { hearInstanceTime } from "../web/src/base/instance-clock.ts";
import { MESSAGES } from "../web/src/base/messages.ts";
import { ITEM } from "./library-storage.ts";
import { itemOf } from "./list-fixtures.ts";
import { cardDrawn, pasteDrawn, tabAt, tabDrawn } from "./pasting-tab.ts";
import { drawn, lastDrawn, openOn, reactPage } from "./react-page.ts";

const LINK = "https://example.com/7";

const NEW = 201;

const KNOWN = 200;

const waited = { id: ITEM, revision: 0, title: "Item 7", processing: false } as const;

const NO_WAIT = { preventDefault: () => {} };

const settledPage = async () => {
  await drawn();
  await drawn();
  await drawn();
};

const pasteLink = async () => {
  lastDrawn(pasteDrawn).change({ target: { value: LINK } });
  await drawn();
  lastDrawn(pasteDrawn).submit(NO_WAIT);
  await drawn();
};

describe("a Paste in the masthead of a page that is not the Library", () => {
  const page = reactPage();

  hearInstanceTime(new Headers({ [NOW_HEADER]: "1000" }));

  async function pasted() {
    cardDrawn.mockClear();

    const answer = Promise.withResolvers<Response>();

    vi.spyOn(globalThis, "fetch").mockImplementation(() => answer.promise);

    const { close } = await openOn(page, tabAt("/bot-setup", [itemOf(ITEM, 1)]));
    const { route, store } = lastDrawn(tabDrawn);

    store.deletions.press(waited);
    await pasteLink();

    return {
      route,
      store,
      close,
      answers: async (status: number) => {
        answer.resolve(
          Response.json({ item: itemOf(ITEM, 1), url: `/items/${String(ITEM)}` }, { status }),
        );
        await settledPage();
      },
    };
  }

  it("keeps an Item that waits for its delete and opens it", async () => {
    const { route, store, close, answers } = await pasted();
    onTestFinished(close);

    assert.equal(store.deletions.hidden().get(ITEM), "waiting");
    await answers(KNOWN);
    assert.equal(store.deletions.hidden().size, 0);
    assert.deepEqual(MESSAGES.shown(), []);
    assert.equal(route.now().address, "/items/7");
  });

  it("goes to the Library for a new Item, which shows its card once", async () => {
    const { route, close, answers } = await pasted();
    onTestFinished(close);

    await answers(NEW);

    const card = lastDrawn(cardDrawn);

    assert.ok(card.kind === "item");
    assert.deepEqual([card.itemId, card.change], [ITEM, "added"]);
    assert.equal(route.now().address, "/");

    route.navigate("/bot-setup");
    await settledPage();
    cardDrawn.mockClear();
    lastDrawn(tabDrawn).route.navigate("/");
    await settledPage();
    assert.deepEqual(
      cardDrawn.mock.calls.map(([again]) => again),
      [null],
    );
  });
});
