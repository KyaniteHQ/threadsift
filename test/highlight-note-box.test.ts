import assert from "node:assert/strict";

import { describe, it, onTestFinished } from "vitest";
import type { TestContext } from "vitest";

import type { HighlightsView } from "../src/core/contract/highlight-contract.ts";
import { BODY_LIMIT_BYTES } from "../src/core/contract/limits.ts";
import { NOTHING } from "../src/core/contract/nothing.ts";
import { SETTINGS } from "../web/src/base/access-text.ts";
import { POST_KEY } from "../web/src/reader/highlight-target.ts";
import { HighlightAction } from "../web/src/reader/HighlightAction.tsx";
import { HighlightList } from "../web/src/reader/HighlightList.tsx";
import { useHighlights } from "../web/src/reader/highlights-context.ts";
import { HighlightsProvider } from "../web/src/reader/Highlights.tsx";
import { ArrivalContext } from "../web/src/reader/place-arrival.ts";
import {
  HIGHLIGHT_LABEL,
  HIGHLIGHT_NOTE,
  KEEP_TOO_LONG,
  NOTE_CHANGED,
  NOTE_FAILED,
  NOTE_KEEP_MINE,
  NOTE_SAVE,
  NOTE_USE_NEWER,
  REMOVE_GROUP,
} from "../web/src/reader/reader-text.ts";
import { answering } from "./hook-page.ts";
import { inLibrary } from "./library-frame.ts";
import { itemOf } from "./list-fixtures.ts";
import { highlightPath, keepPassage, notePassage, textHolding } from "./passage-fixtures.ts";
import { click, popupPage, pressKey } from "./popup-page.ts";
import { openOn } from "./react-page.ts";
import { container, storedItem } from "./reading-fixtures.ts";
import { closeMessages } from "./shown-messages.ts";
import { typeInto } from "./typing.ts";
import { until } from "./until.ts";

const { createElement, useState } = await import("react");

const [BEFORE = "", AFTER = ""] = textHolding("|").split("|");

const KEPT = "red fox";

const KEPT_EXACTLY = "exact red fox";

const BETWEEN = " and a ";

const FREE = "green owl";

const MINE = "Words that exist only in this box.";

const THEIRS = "Words of another device.";

const NO_ARRIVAL = { place: null, waiting: () => false, end: NOTHING };

function Words({ free }: Readonly<{ free: string }>) {
  const [first] = useHighlights().items;
  const kept =
    first === undefined
      ? KEPT
      : createElement("mark", { "data-highlights": String(first.id), tabIndex: -1 }, KEPT);

  return createElement(
    "section",
    null,
    createElement(
      "div",
      { className: "md", "data-target": POST_KEY },
      BEFORE,
      kept,
      BETWEEN,
      free,
      AFTER,
    ),
    createElement(HighlightAction, { targetKey: POST_KEY }),
    createElement(HighlightList, { selectable: true }),
  );
}

describe("the note in the box of a Highlight", () => {
  const { page, select } = popupPage();

  const box = () => page.querySelector(".hl-pop");
  const field = () => page.querySelector("textarea");
  const button = (name: string) =>
    [...page.querySelectorAll(".hl-pop button")].find(({ textContent }) => textContent === name) ??
    null;

  const press = async (name: string) => {
    await until(() => button(name)?.matches(':not([aria-disabled="true"])') === true, name);
    await pressKey(button(name), "Enter");
  };

  const openMark = () => click(page.querySelector("mark"));

  const pressAgain = async (name: string) => {
    const pressed = button(name);

    assert.ok(pressed !== null, name);
    await click(pressed);
  };

  const crossOut = () => click(page.querySelector(".hl-remove"));

  const type = (text: string) => {
    const typed = field();

    assert.ok(typed !== null);
    typeInto(typed, text);
  };

  const write = async (name: string = HIGHLIGHT_NOTE.add) => {
    await press(name);
    await until(() => field() !== null, name);
  };

  async function opened(t: TestContext, free = FREE) {
    const { instance } = await container(t);
    const id = await storedItem(instance.core.db, {
      postText: textHolding(`${KEPT}${BETWEEN}${free}`),
    });
    const path = highlightPath(id, await keepPassage(instance, id, KEPT));
    const sent: Array<string> = [];
    const plain = (asked: string, init: RequestInit) => {
      sent.push(init.method ?? "GET");

      return instance.request(asked, init);
    };
    const answer = answering(t, plain);
    const detail = await instance.detail(id);

    const Shown = () => {
      const [view, setView] = useState<HighlightsView>(detail.highlights);
      const actions = {
        retry: NOTHING,
        reload: NOTHING,
        noteSaved: NOTHING,
        editHighlights: (edit: (was: HighlightsView) => HighlightsView) => {
          setView(edit);
        },
      };

      const props = {
        item: itemOf(id, 1),
        view,
        note: null,
        announce: NOTHING,
        actions,
        exactQuote: (_commentId: string | null, shown: string) =>
          shown === KEPT ? KEPT_EXACTLY : shown,
        children: createElement(Words, { free }),
      };

      return createElement(HighlightsProvider, props);
    };

    const { close } = await openOn(
      page,
      inLibrary(
        instance.database.libraryName(),
        createElement(ArrivalContext, { value: NO_ARRIVAL }, createElement(Shown)),
      ),
    );

    onTestFinished(() => {
      document.getSelection()?.removeAllRanges();
    });
    onTestFinished(close);
    onTestFinished(closeMessages);

    return {
      sent,
      count: (method: string) => sent.filter((each) => each === method).length,
      notes: async () => (await instance.detail(id)).highlights.items.map(({ note }) => note.body),
      writtenElsewhere: (revision = 0) => notePassage(instance, path, THEIRS, revision),
      afterAnswer: (method: string, after: () => Promise<void>) => {
        answer(async (asked, init) => {
          const response = await plain(asked, init);

          if (init.method === method) await after();

          return response;
        });
      },
    };
  }

  const markFree = async (words = FREE) => {
    const free = [...(page.querySelector("[data-target]")?.childNodes ?? [])].find(
      (node) => node.textContent === words,
    );

    assert.ok(free instanceof Text);
    select(free);
    await until(() => box() !== null);
  };

  it("makes the Highlight and its note from the marked words, and clearing the text removes the note", async (t) => {
    const { notes } = await opened(t);

    await markFree();
    await write();
    type(MINE);
    await press(NOTE_SAVE);
    await until(() => box() === null);
    assert.deepEqual(await notes(), [null, MINE]);

    await openMark();
    await write();
    type(MINE);
    await press(NOTE_SAVE);
    await until(() => box() === null);
    await openMark();
    assert.equal(box()?.textContent.includes(MINE), true);
    await write(HIGHLIGHT_NOTE.change);
    type("");
    await press(NOTE_SAVE);
    await until(() => box() === null);
    assert.deepEqual(await notes(), [null, MINE]);
  });

  it("is not made from a passage that is too long to keep, and the Reader says so", async (t) => {
    const long = `${FREE} `.repeat(BODY_LIMIT_BYTES / FREE.length).trim();
    const { notes } = await opened(t, long);

    await markFree(long);
    await press(HIGHLIGHT_LABEL);
    await until(() => page.textContent.includes(KEEP_TOO_LONG));
    assert.deepEqual(await notes(), [null]);
  });

  for (const { when, late } of [
    { when: "before", late: false },
    { when: "after", late: true },
  ]) {
    it(`stays on its own Highlight when the answer to a new one lands ${when} the first letter`, async (t) => {
      const { notes, afterAnswer } = await opened(t);
      const answer = Promise.withResolvers<void>();

      afterAnswer("POST", () => answer.promise);
      await markFree();
      await press(HIGHLIGHT_NOTE.add);
      document.getSelection()?.removeAllRanges();
      document.dispatchEvent(new window.Event("selectionchange"));
      await until(() => box() === null);
      await openMark();
      await write();
      if (late) type(MINE);
      answer.resolve();
      await until(() => page.querySelectorAll(".hl-entry").length === 2);
      if (!late) type(MINE);

      assert.equal(field()?.value, MINE);
      await press(NOTE_SAVE);
      await until(() => box() === null);
      assert.deepEqual(await notes(), [MINE, null]);
    });
  }

  it("is not removed with its Highlight by an Enter held on Remove or a second press, and takes the focus", async (t) => {
    const { count, notes, writtenElsewhere } = await opened(t);

    await openMark();
    await writtenElsewhere();
    await press(REMOVE_GROUP);
    await until(() => box()?.textContent.includes(THEIRS) === true);
    assert.equal(document.activeElement?.textContent, THEIRS);

    await pressKey(button(REMOVE_GROUP), "Enter", true);
    await pressAgain(REMOVE_GROUP);
    assert.equal(count("DELETE"), 1);
    assert.deepEqual(await notes(), [THEIRS]);
    assert.equal(box()?.textContent.includes(THEIRS), true);

    await openMark();
    await press(REMOVE_GROUP);
    await until(() => page.querySelector("mark") === null);
    assert.deepEqual(await notes(), []);
  });

  it("is shown before the list of Highlights removes it", async (t) => {
    const { notes, writtenElsewhere } = await opened(t);

    assert.equal(page.querySelector(".hl-entry .hl-quote")?.textContent, KEPT_EXACTLY);
    await writtenElsewhere();
    await crossOut();
    await until(() => box()?.textContent.includes(THEIRS) === true);
    await click(document.body);
    assert.equal(box(), null);
    await crossOut();
    assert.equal(box()?.textContent.includes(THEIRS), true);
    assert.deepEqual(await notes(), [THEIRS]);
  });

  it("keeps its Highlight from the cross in the list while it is typed and while it is saved", async (t) => {
    const { count, notes, afterAnswer } = await opened(t);
    const answer = Promise.withResolvers<void>();

    await openMark();
    await write();
    type(MINE);
    await crossOut();
    assert.equal(count("DELETE"), 0);
    assert.equal(document.activeElement, field());
    afterAnswer("PUT", () => answer.promise);
    await press(NOTE_SAVE);
    await crossOut();
    answer.resolve();
    await until(() => box() === null);
    assert.equal(count("DELETE"), 0);
    assert.deepEqual(await notes(), [MINE]);
  });

  it("stays in the open box until it is saved, through a press outside, Escape and a lost answer", async (t) => {
    const { count, afterAnswer } = await opened(t);

    await openMark();
    await write();
    type(MINE);
    await click(document.body);
    await click(page.querySelector("mark"));
    await pressKey(field(), "Escape");
    assert.equal(field()?.value, MINE);

    afterAnswer("PUT", () => Promise.reject(new TypeError("the answer was lost")));
    await press(NOTE_SAVE);
    await until(() => box()?.textContent.includes(NOTE_FAILED) === true);
    await click(document.body);
    assert.equal(field()?.value, MINE);
    assert.equal(count("PUT"), 1);
  });

  it("shows the newer text of another device beside the typed one, and writes only what the owner picks", async (t) => {
    const { count, notes, writtenElsewhere } = await opened(t);

    await openMark();
    await write();
    type(MINE);
    await writtenElsewhere();
    await press(NOTE_SAVE);
    await until(() => box()?.textContent.includes(NOTE_CHANGED) === true);
    await pressAgain(NOTE_SAVE);
    assert.equal(count("PUT"), 1);
    assert.equal(field()?.value, MINE);
    assert.equal(box()?.textContent.includes(THEIRS), true);
    await click(document.body);
    assert.equal(field()?.value, MINE);
    assert.deepEqual(await notes(), [THEIRS]);

    await press(NOTE_KEEP_MINE);
    await until(() => box() === null);
    assert.deepEqual(await notes(), [MINE]);

    await writtenElsewhere(2);
    await openMark();
    await write(HIGHLIGHT_NOTE.change);
    type("");
    await press(NOTE_SAVE);
    await press(NOTE_USE_NEWER);
    await click(document.body);
    await openMark();
    assert.equal(box()?.textContent.includes(THEIRS), true);
    assert.deepEqual(await notes(), [THEIRS]);
  });

  it("closes without a change by a press outside or Escape when nothing was typed, and by Cancel", async (t) => {
    const { notes } = await opened(t);

    for (const leave of [
      () => click(document.body),
      () => pressKey(field(), "Escape"),
      async () => {
        type(MINE);
        await press(SETTINGS.cancel);
      },
    ]) {
      await openMark();
      await write();
      await leave();
      assert.equal(box(), null);
    }
    assert.deepEqual(await notes(), [null]);
  });
});
