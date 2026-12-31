import assert from "node:assert/strict";

import { describe, it, onTestFinished, vi } from "vitest";
import type { TestContext } from "vitest";

import { NoteBox } from "../web/src/reader/NoteBox.tsx";
import { NOTE_CHANGED, NOTE_LOST, NOTE_REFUSALS } from "../web/src/reader/reader-text.ts";
import { savedNote } from "./export-restore-fixtures.ts";
import { answering } from "./hook-page.ts";
import type { Instance } from "./instance.ts";
import { inLibrary } from "./library-frame.ts";
import { drawn, openOn, reactPage } from "./react-page.ts";
import { container, storedItem } from "./reading-fixtures.ts";
import { holdLibrary } from "./restore-fixtures.ts";
import { closeMessages, shownTexts } from "./shown-messages.ts";
import { typeInto } from "./typing.ts";
import { until } from "./until.ts";

const { createElement } = await import("react");

const TYPED = "Words that exist only in this box.";

const TITLE = "Private title";

interface Saving {
  readonly instance: Instance;
  readonly item: number;
  readonly answerWith: ReturnType<typeof answering>;
}

interface Refusal {
  readonly why: string;
  readonly says: string;
  readonly refuse: (saving: Saving) => Promise<void> | void;
}

const REFUSALS: ReadonlyArray<Refusal> = [
  {
    why: "the connection is lost",
    says: NOTE_REFUSALS.failed,
    refuse: ({ answerWith }) => {
      answerWith(() => Promise.reject(new TypeError("no connection")));
    },
  },
  {
    why: "the Instance fails",
    says: NOTE_REFUSALS.failed,
    refuse: ({ answerWith }) => {
      answerWith(() => Response.json({ error: "Internal error" }, { status: 500 }));
    },
  },
  {
    why: "the Instance is restoring",
    says: NOTE_REFUSALS.restoring,
    refuse: ({ instance }) => {
      holdLibrary(instance, "running", null);
    },
  },
  {
    why: "another device saved the Note meanwhile",
    says: NOTE_CHANGED,
    refuse: ({ instance, item }) => savedNote(instance, item, "Theirs"),
  },
];

describe("a Note whose save is refused", () => {
  const page = reactPage();

  async function opened(t: TestContext) {
    const { instance } = await container(t);
    const item = await storedItem(instance.core.db);
    const path = `/api/items/${String(item)}/note`;
    const answerWith = answering(t, (_, init) => instance.request(path, init));
    const { note } = await instance.detail(item);
    const name = instance.database.libraryName();

    const { draw, close } = await openOn(
      page,
      inLibrary(
        name,
        createElement(NoteBox, {
          item: { id: item, shownTitle: TITLE, normalizedUrl: "" },
          read: note,
          saved: vi.fn<() => void>(),
        }),
      ),
    );

    onTestFinished(close);
    onTestFinished(closeMessages);

    return {
      instance,
      item,
      answerWith,
      closesItem: () => draw(inLibrary(name, null)),
      leavesLibrary: close,
    };
  }

  async function typesAndSaves(before: () => Promise<void> | void) {
    const field = page.querySelector("textarea");

    assert.ok(field !== null);
    typeInto(field, TYPED);
    await until(() => page.querySelector("button") !== null);
    await before();
    page.querySelector("button")?.dispatchEvent(new window.Event("click", { bubbles: true }));

    return field;
  }

  it.for(REFUSALS)("keeps the typed text in the box and says so, when $why", async (refusal, t) => {
    const saving = await opened(t);
    const field = await typesAndSaves(() => refusal.refuse(saving));

    await until(() => page.textContent.includes(refusal.says));

    assert.equal(field.value, TYPED);
    assert.equal(page.querySelector("textarea"), field);
    assert.deepEqual(shownTexts(), []);
  });

  it.for([
    {
      why: "names the Item in a message when the Item was closed before the answer",
      leaves: "closesItem",
      says: [NOTE_LOST.unanswered.replace("{title}", TITLE)],
    },
    {
      why: "names no Item once the Library itself is left",
      leaves: "leavesLibrary",
      says: [],
    },
  ] as const)("$why", async ({ leaves, says }, t) => {
    const saving = await opened(t);
    const held = Promise.withResolvers<Response>();

    saving.answerWith(() => held.promise);
    await typesAndSaves(() => {});
    await saving[leaves]();
    held.resolve(Response.json({ error: "Internal error" }, { status: 500 }));
    await drawn();
    await drawn();
    assert.deepEqual(shownTexts(), says);
  });
});
