import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { TestContext } from "node:test";

import { ITEM_CHANGED_CODE, NOW_HEADER } from "../src/core/contract/access-contract.ts";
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

const known = itemOf(ITEM, 1);

const stored = (item: object) => ({ item, url: `/items/${String(ITEM)}` });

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

  async function pasted(t: TestContext) {
    cardDrawn.mock.resetCalls();

    const answer = Promise.withResolvers<Response>();

    t.mock.method(globalThis, "fetch", () => answer.promise);

    const { close } = await openOn(page, tabAt("/topics", [itemOf(ITEM, 1)]));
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

  async function pastedWhileDeleting(t: TestContext, unanswered: boolean) {
    t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });

    const calls = new Map<string, PromiseWithResolvers<Response>>();
    const call = (kind: string) => calls.get(kind) ?? assert.fail(`no ${kind} was sent`);

    t.mock.method(globalThis, "fetch", (path: string) => {
      const kind = path.split("/").at(-1) ?? "";
      const answer = Promise.withResolvers<Response>();

      calls.set(kind, answer);

      return answer.promise;
    });

    const { close } = await openOn(page, tabAt("/topics", []));
    const { route, store } = lastDrawn(tabDrawn);

    store.deletions.press(waited);
    t.mock.timers.tick(8000);

    const loses = async (kind: string) => {
      call(kind).reject(new TypeError("no connection"));
      await settledPage();
    };

    if (unanswered) await loses("delete");

    await pasteLink();
    assert.equal(store.deletions.hidden().get(ITEM), "sending");

    return {
      route,
      close,
      sent: (kind: string) => calls.has(kind),
      loses,
      face: () => {
        const { shown, face } = lastDrawn(pasteDrawn);

        return { shown: shown?.kind, title: face?.itemTitle, actions: face?.actions };
      },
      answers: async (kind: string, body: object, status = 200) => {
        call(kind).resolve(Response.json(body, { status }));
        await settledPage();
      },
    };
  }

  const WITHOUT_OPEN = { shown: "item", title: "Item 7", actions: "dismiss" } as const;

  const CLOSED = { shown: undefined, title: undefined, actions: undefined } as const;

  const changed = { error: "changed", code: ITEM_CHANGED_CODE, item: known };

  for (const [phase, unanswered] of [
    ["on its way", false],
    ["checked again after no answer", true],
  ] as const) {
    it(`shows its result without Open while the delete is ${phase}`, async (t) => {
      const { route, close, face, answers } = await pastedWhileDeleting(t, unanswered);

      await answers("items", stored(known));
      assert.deepEqual(face(), WITHOUT_OPEN);
      assert.equal(route.now().address, "/topics");
      await close();
    });
  }

  it("offers Open once the Instance kept the Item, and closes once it deleted the Item", async (t) => {
    const kept = await pastedWhileDeleting(t, false);

    await kept.answers("items", stored(known));
    await kept.answers("delete", changed, 409);
    assert.deepEqual(kept.face(), { ...WITHOUT_OPEN, actions: "open" });
    assert.equal(kept.route.now().address, "/topics");
    await kept.close();
    t.mock.timers.reset();
    t.mock.restoreAll();

    const deleted = await pastedWhileDeleting(t, false);

    await deleted.answers("items", stored(known));
    await deleted.answers("delete", { outcome: "deleted" });
    assert.deepEqual(deleted.face(), CLOSED);
    await deleted.close();
  });

  it("follows an Item that is still processed until it is ready", async (t) => {
    const { close, face, answers } = await pastedWhileDeleting(t, false);

    await answers("items", stored({ ...known, status: "processing" }));
    assert.equal(face().actions, "none");
    t.mock.timers.tick(3000);
    await answers("status", { item: known });
    assert.deepEqual(face(), WITHOUT_OPEN);
    await close();
  });

  it("reads that Item no more once the next Paste failed", async (t) => {
    const { close, face, answers, loses, sent } = await pastedWhileDeleting(t, false);

    await answers("items", stored({ ...known, status: "processing" }));
    await pasteLink();
    await loses("items");
    assert.equal(face().shown, "notice");
    t.mock.timers.tick(9000);
    await settledPage();
    assert.equal(sent("status"), false);
    await close();
  });

  it("shows no result on the page the owner went to before the answer", async (t) => {
    const { route, close, face, answers } = await pastedWhileDeleting(t, false);

    route.navigate("/log");
    await settledPage();
    await answers("items", stored(known));
    assert.deepEqual(face(), CLOSED);
    await close();
  });
});
