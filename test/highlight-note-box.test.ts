import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import { describe, it, onTestFinished } from "vitest";
import type { TestContext } from "vitest";

import type { HighlightsView } from "../src/core/contract/highlight-contract.ts";
import { NOTHING } from "../src/core/contract/nothing.ts";
import { SETTINGS } from "../web/src/base/access-text.ts";
import { useHighlights } from "../web/src/reader/highlights-context.ts";
import { ArrivalContext } from "../web/src/reader/place-arrival.ts";
import {
  HIGHLIGHT_BOX,
  NOTE_CHANGED,
  NOTE_KEEP_MINE,
  NOTE_REFUSALS,
  NOTE_USE_NEWER,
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

const BETWEEN = " and a ";

const FREE = "green owl";

const MINE = "Words that exist only in this box.";

const THEIRS = "Words of another device.";

const NO_ARRIVAL = { place: null, waiting: () => false, end: NOTHING };

function Words() {
  const [first] = useHighlights().items;

  return createElement(
    "div",
    { "data-target": "#post" },
    BEFORE,
    first === undefined
      ? KEPT
      : createElement("mark", { "data-highlights": String(first.id), tabIndex: 0 }, KEPT),
    BETWEEN,
    FREE,
    AFTER,
  );
}

describe("the box of a Highlight", () => {
  const { page, select } = popupPage();

  const buttonOf = (name: string) =>
    [...page.querySelectorAll("button")].find(({ textContent }) => textContent === name) ?? null;

  const press = async (name: string) => {
    await until(() => buttonOf(name) !== null, name);
    await until(() => buttonOf(name)?.getAttribute("aria-disabled") !== "true", name);
    await pressKey(buttonOf(name), "Enter");
  };

  const editor = () => page.querySelector("textarea");

  const type = (text: string) => {
    const field = editor();

    assert.ok(field !== null);
    typeInto(field, text);
  };

  const write = async (text: string, name: string = HIGHLIGHT_BOX.addNote) => {
    await press(name);
    await until(() => editor() !== null);
    type(text);
  };

  const pressBlocked = async (name: string) => {
    assert.equal(buttonOf(name)?.getAttribute("aria-disabled"), "true", name);
    await click(buttonOf(name));
  };

  const markFree = () => {
    const free = [...(page.querySelector("[data-target]")?.childNodes ?? [])].find(
      (node) => node.textContent === FREE,
    );

    assert.ok(free instanceof Text);
    select(free);
  };

  async function opened(t: TestContext) {
    const { HighlightsProvider } = await import("../web/src/reader/Highlights.tsx");
    const { instance } = await container(t);
    const id = await storedItem(instance.core.db, {
      postText: `${BEFORE}${KEPT}${BETWEEN}${FREE}${AFTER}`,
    });
    const highlight = await keepPassage(instance, id, KEPT);
    const sent: Array<string> = [];

    const plain = (path: string, init: RequestInit) => {
      sent.push(init.method ?? "GET");

      return instance.request(path, init);
    };

    const answer = answering(t, plain);
    const detail = await instance.detail(id);

    const stored = async () => (await instance.detail(id)).highlights.items;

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
        announce: NOTHING,
        actions,
        children: createElement(Words),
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

    onTestFinished(close);
    onTestFinished(closeMessages);

    return {
      stored,
      count: (method: string) => sent.filter((each) => each === method).length,
      loseSaves: () => {
        answer(async (path, init) => {
          await plain(path, init);

          throw new TypeError("the answer was lost");
        });
      },
      openMark: () => pressKey(page.querySelector("mark"), "Enter"),
      writtenElsewhere: (revision = 0) =>
        notePassage(instance, highlightPath(id, highlight), THEIRS, revision),
      holdNew: (lost: boolean) => {
        const held = Promise.withResolvers<void>();

        answer(async (path, init) => {
          const response = await instance.request(path, init);

          if (init.method === "POST") await held.promise;
          if (init.method === "POST" && lost) throw new TypeError("the answer was lost");

          return response;
        });

        return held.resolve;
      },
    };
  }

  it("saves the note on its Highlight", async (t) => {
    const { stored, openMark } = await opened(t);

    await openMark();
    await write(MINE);
    await press(HIGHLIGHT_BOX.saveNote);
    await until(() => editor() === null);

    assert.deepEqual((await stored())[0]?.note, { body: MINE, revision: 1 });
  });

  it("makes the Highlight and its note from the marked words, and an empty text removes the note", async (t) => {
    const { stored, openMark } = await opened(t);
    const bodies = async () => (await stored()).map(({ note }) => note.body);

    markFree();
    await write(MINE);
    await press(HIGHLIGHT_BOX.saveNote);
    await until(() => editor() === null);
    assert.deepEqual(await bodies(), [null, MINE]);

    await openMark();
    await write(MINE);
    await press(HIGHLIGHT_BOX.saveNote);
    await until(() => editor() === null);
    await openMark();
    await write("", HIGHLIGHT_BOX.changeNote);
    await press(HIGHLIGHT_BOX.saveNote);
    await until(() => editor() === null);
    assert.deepEqual(await bodies(), [null, MINE]);
  });

  it("keeps typed text through a press outside, Escape, the mark and a lost answer, until Cancel", async (t) => {
    const { stored, openMark, count, loseSaves } = await opened(t);

    await openMark();
    await write(MINE);
    await click(document.body);
    await click(page.querySelector("mark"));
    assert.equal(document.activeElement, editor());
    await pressKey(editor(), "Escape");
    assert.equal(editor()?.value, MINE);

    loseSaves();
    await press(HIGHLIGHT_BOX.saveNote);
    await until(() => page.textContent.includes(NOTE_REFUSALS.failed));
    await click(document.body);
    assert.equal(editor()?.value, MINE);
    assert.equal(count("PUT"), 1);

    await press(SETTINGS.cancel);
    assert.equal(editor(), null);
    assert.equal((await stored())[0]?.note.body, MINE);
  });

  it("shows both texts when another device wrote first, and writes only the one the owner picks", async (t) => {
    const { stored, openMark, writtenElsewhere, count } = await opened(t);

    await openMark();
    await write(MINE);
    await writtenElsewhere();
    await press(HIGHLIGHT_BOX.saveNote);
    await until(() => page.textContent.includes(NOTE_CHANGED));
    await pressBlocked(HIGHLIGHT_BOX.saveNote);

    assert.equal(count("PUT"), 1);
    assert.equal(editor()?.value, MINE);
    assert.ok(page.textContent.includes(THEIRS));
    assert.equal((await stored())[0]?.note.body, THEIRS);

    await press(NOTE_KEEP_MINE);
    await until(() => editor() === null);

    assert.equal((await stored())[0]?.note.body, MINE);

    await writtenElsewhere(2);
    await openMark();
    await write("", HIGHLIGHT_BOX.changeNote);
    await press(HIGHLIGHT_BOX.saveNote);
    await press(NOTE_USE_NEWER);
    assert.equal(editor()?.value, THEIRS);
    await press(SETTINGS.cancel);
    assert.ok(page.textContent.includes(THEIRS));
    assert.equal((await stored())[0]?.note.body, THEIRS);
  });

  it("keeps a Highlight whose note was written elsewhere from a held Enter and a second press on Remove, until it is opened again", async (t) => {
    const { stored, openMark, writtenElsewhere, count } = await opened(t);

    await openMark();
    await writtenElsewhere();
    await press(HIGHLIGHT_BOX.remove);
    await until(() => page.textContent.includes(THEIRS));

    assert.equal(document.activeElement?.textContent, THEIRS);
    await pressKey(buttonOf(HIGHLIGHT_BOX.remove), "Enter", true);
    await pressBlocked(HIGHLIGHT_BOX.remove);
    await delay(100);

    assert.equal(count("DELETE"), 1);
    assert.equal((await stored())[0]?.note.body, THEIRS);

    await openMark();
    await press(HIGHLIGHT_BOX.remove);
    await until(() => page.querySelector("mark") === null);

    assert.deepEqual(await stored(), []);
  });

  for (const lost of [false, true]) {
    it(`keeps the text typed on another Highlight when ${lost ? "no answer" : "the answer"} to a new one comes late`, async (t) => {
      const { stored, openMark, holdNew } = await opened(t);
      const land = holdNew(lost);

      markFree();
      await press(HIGHLIGHT_BOX.addNote);
      await openMark();
      await write(MINE);
      land();
      await delay(100);

      assert.equal(editor()?.value, MINE);
      await press(HIGHLIGHT_BOX.saveNote);
      await until(() => editor() === null);
      assert.deepEqual(
        (await stored()).map(({ note }) => note.body),
        [MINE, null],
      );
    });
  }
});
