import assert from "node:assert/strict";

import { describe, it, vi, onTestFinished } from "vitest";
import type { TestContext } from "vitest";

import { NOW_HEADER } from "../src/core/contract/access-contract.ts";
import { BODY_LIMIT_BYTES } from "../src/core/contract/limits.ts";
import { hearInstanceTime } from "../web/src/base/instance-clock.ts";
import { MESSAGES } from "../web/src/base/messages.ts";
import { LINKS_AT_ONCE } from "../web/src/paste/batch-run.ts";
import { fetchStandIn } from "./fetch-stand-in.ts";
import { ITEM, enter } from "./library-storage.ts";
import { itemOf } from "./list-fixtures.ts";
import { cardDrawn, pasteDrawn, tabAt, tabDrawn } from "./pasting-tab.ts";
import { drawn, lastDrawn, openOn, reactPage } from "./react-page.ts";
import { until } from "./until.ts";
import { instanceBefore, page as webPage } from "./waiting-fixtures.ts";

const LINK = "https://example.com/7";

const PRIVATE = Array.from({ length: 6 }, (_, at) => `http://10.0.0.1/(${String(at)})`);

const TOO_LONG = `https://new.invalid/${"a".repeat(BODY_LIMIT_BYTES)}`;

const NOT_KEPT = [...PRIVATE, TOO_LONG];

const NEXT = "https://new.invalid/2";

const NEW = 201;

const KNOWN = 200;

const waited = { id: ITEM, revision: 0, title: "Item 7", processing: false } as const;

const NO_WAIT = { preventDefault: () => {} };

const paste = () => lastDrawn(pasteDrawn);

const listsHeld = () => Object.keys(localStorage).filter((key) => key.includes(".links.")).length;

const settledPage = async () => {
  await drawn();
  await drawn();
  await drawn();
};

const pasteLink = async () => {
  paste().change({ target: { value: LINK } });
  await drawn();
  paste().submit(NO_WAIT);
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

  it("keeps the refused and too long links of a list whole in the field, but never over typed text", async (t) => {
    const { instance } = await instanceBefore(t, ["new.invalid"], webPage);

    fetchStandIn((path, init) => instance.request(path, init));

    const { close } = await openOn(page, tabAt("/bot-setup", []));
    onTestFinished(close);

    const ended = async () => {
      await drawn();
      await until(() => !paste().saving, "the end of the run");
    };

    const list = ["https://new.invalid/1", ...NOT_KEPT, "https://dead.invalid/1"].join("\n");

    await paste().choose({ text: () => Promise.resolve(list) });
    await drawn();
    paste().submit(NO_WAIT);
    await ended();
    assert.equal(paste().value, NOT_KEPT.join(" "));

    const { value: kept } = paste();
    const end = kept.length;

    paste().pasteMany({
      clipboardData: { getData: () => NEXT },
      currentTarget: { value: kept, selectionStart: end, selectionEnd: end },
      preventDefault: () => {},
    });
    await drawn();
    assert.equal(paste().value, [...NOT_KEPT, NEXT].join(" "));

    const edited = [...NOT_KEPT.slice(1), NEXT];
    const typedOn = `${edited.join(" ")} https://`;

    paste().change({ target: { value: edited.join(" ") } });
    await drawn();
    paste().submit(NO_WAIT);
    paste().change({ target: { value: typedOn } });
    await ended();

    const { shown, value } = paste();

    assert.ok(shown?.kind === "many");
    assert.deepEqual(shown.links, edited);
    assert.equal(value, typedOn);
  });

  const LIST = Array.from(
    { length: LINKS_AT_ONCE * 2 + 1 },
    (_, at) => `https://new.invalid/${String(at)}`,
  );

  async function leftAfterOneBatch(t: TestContext) {
    const { instance } = await instanceBefore(t, ["new.invalid"], webPage);
    const lost = Promise.withResolvers<Response>();
    let batches = 0;

    fetchStandIn((path, init) => {
      if (path.endsWith("/batch")) batches += 1;

      return batches > 1 ? lost.promise : instance.request(path, init);
    });

    const { close } = await openOn(page, tabAt("/bot-setup", []));

    await paste().choose({ text: () => Promise.resolve(LIST.join("\n")) });
    await drawn();
    paste().submit(NO_WAIT);
    await until(() => batches === 2, "the second batch");
    await close();

    const reopened = await openOn(page, tabAt("/bot-setup", []));
    onTestFinished(reopened.close);

    return {
      instance,
      reopened,
      loseTheBatch: async () => {
        lost.reject(new TypeError("the page is gone"));
        await until(() => paste().shown !== null, "the card of the list");
        fetchStandIn((path, init) => instance.request(path, init));
      },
    };
  }

  it("shows a list whose page closed before the end, and sends the rest", async (t) => {
    const { instance, reopened, loseTheBatch } = await leftAfterOneBatch(t);

    assert.equal(paste().shown, null, "while the first page still sends");
    await loseTheBatch();

    const { shown, face } = paste();

    assert.ok(shown?.kind === "many");
    assert.deepEqual(shown.progress.left, LIST.slice(LINKS_AT_ONCE));
    assert.equal(face?.title, "Stopped after 20 of 41 links");

    paste().retry();
    await drawn();
    await until(() => !paste().saving, "the end of the run");
    assert.equal(instance.database.rowCount("items"), LIST.length);

    await reopened.close();
    onTestFinished((await openOn(page, tabAt("/bot-setup", []))).close);
    await settledPage();
    assert.equal(paste().shown, null, "after the whole list was sent");
  });

  it("forgets the rest of a list when another library is entered", async (t) => {
    const { loseTheBatch } = await leftAfterOneBatch(t);

    await loseTheBatch();
    assert.equal(listsHeld(), 1);
    await enter("another");
    assert.equal(listsHeld(), 0);
  });

  it("forgets the rest of a list after Dismiss", async (t) => {
    const { reopened, loseTheBatch } = await leftAfterOneBatch(t);

    await loseTheBatch();
    assert.equal(listsHeld(), 1);
    paste().dismiss();
    await drawn();
    assert.deepEqual([listsHeld(), paste().shown], [0, null]);
    await reopened.close();
  });

  it("keeps the rest of a list that was never shown when another card is dismissed", async (t) => {
    const { reopened, loseTheBatch } = await leftAfterOneBatch(t);

    paste().change({ target: { value: `${TOO_LONG} ${TOO_LONG}b` } });
    await drawn();
    paste().submit(NO_WAIT);
    await until(() => paste().shown !== null && !paste().saving, "the end of the other run");
    await loseTheBatch();
    await settledPage();
    assert.equal(paste().face?.title, "Nothing saved");
    paste().dismiss();
    await drawn();
    assert.equal(listsHeld(), 1);
    await reopened.close();
  });
});
