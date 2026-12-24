import assert from "node:assert/strict";
import { after, afterEach, before, describe, it, mock } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";

import { parseHTML } from "linkedom";

import { DatabaseContext } from "../web/src/database-context.ts";
import { keepDraft } from "../web/src/note-draft.ts";
import { openSave, sendNote } from "../web/src/note-saves.ts";
import { useNote } from "../web/src/use-note.ts";
import { keptGlobals } from "./kept-globals.ts";
import {
  ITEM,
  LIBRARY,
  noteLibraryAsAnotherTab,
  refuseAll,
  withFreshStorage,
} from "./note-storage.ts";

const { createElement, useLayoutEffect, useRef } = await import("react");

const LONGER_THAN_A_TURN_OF_REACT_MS = 20;

const READ = { body: "A", revision: 1 };

const SENT = { body: "B", revision: 1 };

const DATABASE = {
  viewer: "owner",
  name: LIBRARY,
  noItems: false,
  signIn: null,
  spentResetCodeIn: null,
  mount: 1,
  recheck: mock.fn(),
  adopt: () => Promise.resolve(false),
} as const;

const ignored = mock.fn();

type Draw = (note: Readonly<ReturnType<typeof useNote>>) => void;

function Editor({ beforeEffects }: Readonly<{ beforeEffects: Draw }>) {
  const field = useRef(null);
  const note = useNote(ITEM, READ, { field, saved: ignored });
  const { draft, pending, failed } = note;

  useLayoutEffect(() => {
    beforeEffects(note);
  });

  return createElement(
    "p",
    null,
    `${draft} ${pending ? "saving" : ""}${failed ? "failed" : ""}`,
    createElement("textarea", { ref: field }),
  );
}

function removeRecord(): () => void {
  localStorage.clear();

  return () => {
    noteLibraryAsAnotherTab(LIBRARY);
  };
}

async function drawn(): Promise<void> {
  await nextTurn();
  await nextTurn();
  await nextTurn();
}

async function openEditor(page: Readonly<Element>, beforeEffects: Draw) {
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(page);

  root.render(
    createElement(DatabaseContext, { value: DATABASE }, createElement(Editor, { beforeEffects })),
  );
  await drawn();

  return async (): Promise<void> => {
    root.unmount();
    await drawn();
  };
}

async function openNote(page: Readonly<Element>) {
  const draw = mock.fn<Draw>();
  const close = await openEditor(page, draw);

  const note = () => {
    const last = draw.mock.calls.at(-1)?.arguments[0];

    assert.ok(last);

    return last;
  };

  return { note, close };
}

function editorPage() {
  const restore = keptGlobals(["window", "document"]);
  const { window, document } = parseHTML("<!doctype html><main></main>");
  const page = document.querySelector("main");

  assert.ok(page);
  withFreshStorage();

  before(() => {
    for (const [name, value] of Object.entries({ window, document })) {
      Object.defineProperty(globalThis, name, { configurable: true, value });
    }
  });

  afterEach(() => {
    mock.restoreAll();
  });

  after(restore);

  return page;
}

describe("an editor of a Note whose save runs", () => {
  const page = editorPage();

  it("takes the answer that arrives between its first drawing and its effects", async () => {
    const { promise, reject } = Promise.withResolvers<Response>();

    mock.method(globalThis, "fetch", () => promise);

    const answer = sendNote(LIBRARY, ITEM, SENT);

    const loseAnswer = (): void => {
      const until = performance.now() + LONGER_THAN_A_TURN_OF_REACT_MS;

      assert.equal(page.textContent, "B saving");
      reject(new TypeError("no connection"));
      while (performance.now() < until);
    };

    const close = await openEditor(page, mock.fn(ignored, loseAnswer, { times: 1 }));

    await answer;
    await drawn();
    assert.equal(page.textContent, "B failed");
    assert.equal(openSave(LIBRARY, ITEM)?.answer, null);
    await close();
  });

  it("gives the focus to its field when the answer to Keep mine takes the pressed button away", async () => {
    const answers = [
      Response.json({ error: "conflict", note: { body: "C", revision: 2 } }, { status: 409 }),
      new Response(null, { status: 412 }),
    ];

    mock.method(globalThis, "fetch", () => Promise.resolve(answers.shift()));
    keepDraft(LIBRARY, ITEM, SENT, null);

    const { note, close } = await openNote(page);
    const focus = mock.fn();

    page.querySelector("textarea")?.addEventListener("focus", focus);
    note().save();
    await drawn();
    assert.equal(note().newer?.body, "C");
    assert.equal(focus.mock.callCount(), 0);
    note().keepMine();
    await drawn();
    assert.equal(note().replaced, true);
    assert.equal(focus.mock.callCount(), 1);
    await close();
  });
});

describe("an editor that could not read the stored draft of its Note", () => {
  const page = editorPage();

  const failures = [
    ["the browser refuses the record of the library", () => refuseAll("localStorage")],
    ["no record names the library", removeRecord],
    ["the browser refuses the draft", () => refuseAll("sessionStorage")],
  ] as const;

  for (const [failure, fail] of failures) {
    it(`leaves it for the next editor when ${failure}`, async () => {
      keepDraft(LIBRARY, ITEM, SENT, null);

      const allow = fail();
      const close = await openEditor(page, allow);

      assert.equal(page.textContent, "A ");
      await close();

      const closeNext = await openEditor(page, ignored);

      assert.equal(page.textContent, "B ");
      await closeNext();
    });
  }

  it("leaves it too when the owner types and takes the typed text back", async () => {
    keepDraft(LIBRARY, ITEM, SENT, null);

    const allow = removeRecord();
    const { note, close } = await openNote(page);

    note().edit("typed");
    await drawn();
    assert.equal(page.textContent, "typed ");
    await drawn();
    assert.equal(note().onlyHere, true);
    note().edit(READ.body);
    await drawn();
    await drawn();
    assert.equal(note().onlyHere, false);
    await close();
    allow();

    const closeNext = await openEditor(page, ignored);

    assert.equal(page.textContent, "B ");
    await closeNext();
  });
});
