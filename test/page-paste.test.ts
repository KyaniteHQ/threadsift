import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { TestContext } from "node:test";

import { NOW_HEADER } from "../src/core/contract/access-contract.ts";
import { hearInstanceTime } from "../web/src/instance-clock.ts";
import { MESSAGES } from "../web/src/messages.ts";
import { itemOf } from "./list-fixtures.ts";
import { ITEM } from "./note-storage.ts";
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

describe("a Paste in the masthead of a page that is not the Library", () => {
  const page = reactPage();

  hearInstanceTime(new Headers({ [NOW_HEADER]: "1000" }));

  async function pasted(t: TestContext) {
    cardDrawn.mock.resetCalls();

    const answer = Promise.withResolvers<Response>();

    t.mock.method(globalThis, "fetch", () => answer.promise);

    const { close } = await openOn(page, tabAt("/topics", [itemOf(ITEM, 1)]));
    const { route, store } = lastDrawn(tabDrawn);

    store.deletions.press(waited);
    lastDrawn(pasteDrawn).change({ target: { value: LINK } });
    await drawn();
    lastDrawn(pasteDrawn).submit(NO_WAIT);
    await drawn();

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

  it("keeps an Item that waits for its delete and opens it", async (t) => {
    const { route, store, close, answers } = await pasted(t);

    assert.equal(store.deletions.hidden().get(ITEM), "waiting");
    await answers(KNOWN);
    assert.equal(store.deletions.hidden().size, 0);
    assert.deepEqual(MESSAGES.shown(), []);
    assert.equal(route.now().address, "/items/7");
    await close();
  });

  it("goes to the Library for a new Item, which shows its card once", async (t) => {
    const { route, close, answers } = await pasted(t);

    await answers(NEW);

    const card = lastDrawn(cardDrawn);

    assert.ok(card.kind === "item");
    assert.deepEqual([card.itemId, card.change], [ITEM, "added"]);
    assert.equal(route.now().address, "/");
    await close();
  });

  for (const status of [KNOWN, NEW]) {
    for (const to of ["/log", "/items/3"]) {
      it(`stays at ${to} when the owner went there before the answer ${String(status)}, and still keeps the Item`, async (t) => {
        const { route, store, close, answers } = await pasted(t);

        route.navigate(to);
        await settledPage();

        const { visit } = route.now();

        await answers(status);
        assert.equal(route.now().address, to);
        assert.equal(route.now().visit, visit);
        assert.equal(store.deletions.hidden().size, 0);
        await close();
      });
    }
  }
});
