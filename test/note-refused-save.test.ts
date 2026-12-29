import assert from "node:assert/strict";

import { describe, it, onTestFinished, vi } from "vitest";
import type { TestContext } from "vitest";

import { DatabaseContext } from "../web/src/data/database-context.ts";
import { NoteBox } from "../web/src/reader/NoteBox.tsx";
import { NOTE_CHANGED, NOTE_FAILED, NOTE_RESTORING } from "../web/src/reader/reader-text.ts";
import { refused } from "./browser-storage.ts";
import { savedNote } from "./export-restore-fixtures.ts";
import { answering } from "./hook-page.ts";
import type { Instance } from "./instance.ts";
import { enter } from "./note-storage.ts";
import { DATABASE, openOn, reactPage } from "./react-page.ts";
import { container, storedItem } from "./reading-fixtures.ts";
import { holdLibrary } from "./restore-fixtures.ts";
import { typeInto } from "./typing.ts";
import { until } from "./until.ts";

const { createElement } = await import("react");

const TYPED = "Words that exist only in this box.";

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
    says: NOTE_FAILED,
    refuse: ({ answerWith }) => {
      answerWith(() => Promise.reject(new TypeError("no connection")));
    },
  },
  {
    why: "the Instance fails",
    says: NOTE_FAILED,
    refuse: ({ answerWith }) => {
      answerWith(() => Response.json({ error: "Internal error" }, { status: 500 }));
    },
  },
  {
    why: "the Instance is restoring",
    says: NOTE_RESTORING,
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

describe("a Note whose save is refused, in a browser that can store no draft", () => {
  const page = reactPage();

  async function opened(t: TestContext) {
    const { instance } = await container(t);
    const item = await storedItem(instance.core.db);
    const path = `/api/items/${String(item)}/note`;
    const answerWith = answering(t, (_, init) => instance.request(path, init));
    const { note } = await instance.detail(item);
    const name = instance.database.libraryName();

    await enter(name);
    refused.add("getItem").add("setItem").add("ownKeys");

    const { close } = await openOn(
      page,
      createElement(
        DatabaseContext,
        { value: { ...DATABASE, name } },
        createElement(NoteBox, { itemId: item, read: note, saved: vi.fn<() => void>() }),
      ),
    );

    onTestFinished(close);

    return { instance, item, answerWith };
  }

  it.for(REFUSALS)("keeps the typed text in the box and says so, when $why", async (refusal, t) => {
    const saving = await opened(t);
    const field = page.querySelector("textarea");

    assert.ok(field !== null);
    typeInto(field, TYPED);
    await until(() => page.querySelector("button") !== null);
    await refusal.refuse(saving);
    page.querySelector("button")?.dispatchEvent(new window.Event("click", { bubbles: true }));
    await until(() => page.textContent.includes(refusal.says));

    assert.equal(field.value, TYPED);
    assert.equal(page.querySelector("textarea"), field);
  });
});
