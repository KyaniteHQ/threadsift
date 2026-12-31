import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import { describe, it, vi, onTestFinished } from "vitest";

import { NOW_HEADER } from "../src/core/contract/access-contract.ts";
import { BODY_LIMIT_BYTES } from "../src/core/contract/limits.ts";
import { hearInstanceTime } from "../web/src/base/instance-clock.ts";
import { MESSAGES } from "../web/src/base/messages.ts";
import { fetchStandIn } from "./fetch-stand-in.ts";
import { ITEM } from "./library-storage.ts";
import { itemOf } from "./list-fixtures.ts";
import { drawn, lastDrawn, openOn, reactPage } from "./react-page.ts";
import { typeInto } from "./typing.ts";
import { until } from "./until.ts";
import { instanceBefore, page as webPage } from "./waiting-fixtures.ts";

const LINK = "https://example.com/7";

const PRIVATE = Array.from({ length: 6 }, (_, at) => `http://10.0.0.1/(${String(at)})`);

const TOO_LONG = `https://new.invalid/${"a".repeat(BODY_LIMIT_BYTES)}`;

const NOT_KEPT = [...PRIVATE, TOO_LONG];

const NEXT = "https://new.invalid/2";

const SLOW_MS = 300;

const NEW = 201;

const KNOWN = 200;

const REFUSED = 400;

const SAVED = { item: itemOf(ITEM, 1), url: "/items/7" };

const waited = { id: ITEM, revision: 0, title: "Item 7", processing: false } as const;

const settledPage = async () => {
  await drawn();
  await drawn();
  await drawn();
};

describe("the box on a page that is not the Library", () => {
  const page = reactPage();

  hearInstanceTime(new Headers({ [NOW_HEADER]: "1000" }));

  async function opened(viewer: "owner" | "visitor" = "owner", address = "/highlights") {
    const { pasteDrawn, searched, tabAt, tabDrawn } = await import("./pasting-tab.ts");
    const answer = Promise.withResolvers<Response>();
    const asked = vi.spyOn(globalThis, "fetch").mockImplementation(() => answer.promise);
    const { close } = await openOn(page, tabAt(address, viewer));

    onTestFinished(close);
    searched.mockClear();
    asked.mockClear();

    const box = () => {
      const field = page.querySelector("textarea");

      assert.ok(field);

      return field;
    };

    return {
      ...lastDrawn(tabDrawn),
      asked,
      searched,
      shown: () => lastDrawn(pasteDrawn).shown,
      box,
      type: async (text: string) => {
        typeInto(box(), text);
        await drawn();
      },
      enter: async (composing = false) => {
        const press = new window.Event("keydown", { bubbles: true, cancelable: true });

        box().dispatchEvent(Object.assign(press, { key: "Enter", isComposing: composing }));
        await drawn();
      },
      drop: async (file: Readonly<Pick<File, "text">>) => {
        const drop = new window.Event("drop", { bubbles: true, cancelable: true });

        box().dispatchEvent(Object.assign(drop, { dataTransfer: { files: [file] } }));
        await settledPage();

        return drop.defaultPrevented;
      },
      answers: async (status: number, body: object) => {
        answer.resolve(Response.json(body, { status }));
        await settledPage();
      },
    };
  }

  it("searches for words and saves a link, and an Enter that ends a composed word does neither", async () => {
    const { asked, searched, type, enter } = await opened();

    await type("ups battery");
    await enter(true);
    assert.equal(searched.mock.calls.length, 0);
    await enter();
    assert.deepEqual(searched.mock.calls, [["ups battery"]]);
    assert.equal(asked.mock.calls.length, 0);

    await type(`read ${LINK} later`);
    await enter(true);
    assert.equal(asked.mock.calls.length, 0);
    await enter();
    assert.equal(asked.mock.calls.length, 1);
    assert.equal(searched.mock.calls.length, 1);
  });

  it("keeps the link when the save fails, and says what went wrong", async () => {
    const { box, shown, type, enter, answers, route } = await opened();

    await type(LINK);
    await enter();
    await answers(REFUSED, { error: "refused", code: "refused-host" });
    assert.equal(box().value, LINK);
    assert.equal(shown()?.kind, "notice");
    assert.equal(route.now().address, "/highlights");
  });

  it("keeps an Item that waits for its delete and opens it", async () => {
    const { route, store, type, enter, answers } = await opened();

    store.deletions.press(waited);
    await type(LINK);
    await enter();
    assert.equal(store.deletions.hidden().get(ITEM), "waiting");
    await answers(KNOWN, SAVED);
    assert.equal(store.deletions.hidden().size, 0);
    assert.deepEqual(MESSAGES.shown(), []);
    assert.equal(route.now().address, "/items/7");
  });

  for (const address of ["/highlights", "/?topic=gardening"]) {
    it(`goes to the Library for a new Item whose answer takes long, from ${address}`, async () => {
      const { route, type, enter, answers } = await opened("owner", address);

      await type(LINK);
      await enter();
      await delay(SLOW_MS);
      await answers(NEW, SAVED);
      assert.equal(route.now().address, "/");
    });
  }

  it("refuses a file that a visitor of the demo drops, before it is read", async () => {
    const { asked, box, drop, route } = await opened("visitor");
    const text = vi.fn<() => Promise<string>>(() => Promise.resolve(LINK));

    assert.equal(await drop({ text }), true, "the browser does not open the file");
    assert.equal(text.mock.calls.length, 0);
    assert.equal(box().value, "");
    assert.equal(asked.mock.calls.length, 0);
    assert.equal(route.now().address, "/highlights");
  });

  it("keeps the refused and too long links of a list whole in the box, but never over typed text", async (t) => {
    const { instance } = await instanceBefore(t, ["new.invalid"], webPage);
    const { box, type, enter, drop } = await opened();
    const { pasteDrawn } = await import("./pasting-tab.ts");

    let held = Promise.resolve();

    fetchStandIn(async (path, init) => {
      await held;

      return instance.request(path, init);
    });

    const ended = async () => {
      await drawn();
      await until(() => !lastDrawn(pasteDrawn).saving, "the end of the run");
    };

    const list = ["https://new.invalid/1", ...NOT_KEPT, "https://dead.invalid/1"].join("\n");

    await drop({ text: () => Promise.resolve(list) });
    await enter();
    await ended();
    assert.equal(box().value, NOT_KEPT.join("\n"));

    const end = box().value.length;
    const paste = new window.Event("paste", { bubbles: true, cancelable: true });

    Object.assign(box(), { selectionStart: end, selectionEnd: end });
    box().dispatchEvent(Object.assign(paste, { clipboardData: { getData: () => NEXT } }));
    await drawn();
    assert.equal(box().value, [...NOT_KEPT, NEXT].join("\n"));

    const edited = [...NOT_KEPT.slice(1), NEXT];
    const answers = Promise.withResolvers<void>();

    held = answers.promise;
    await type(edited.join(" "));
    await enter();
    assert.equal(box().value, edited.join("\n"));

    const typedOn = `${edited.join("\n")} https://`;

    await type(typedOn);
    answers.resolve();
    await ended();

    const { shown } = lastDrawn(pasteDrawn);

    assert.ok(shown?.kind === "many");
    assert.deepEqual(shown.links, edited);
    assert.equal(box().value, typedOn);
  });
});
