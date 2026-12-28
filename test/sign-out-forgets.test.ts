import assert from "node:assert/strict";

import { describe, it, vi, onTestFinished } from "vitest";

import { useSessionView } from "../web/src/app/use-session-view.ts";
import { signedOutInAnotherTab } from "../web/src/data/entered-library.ts";
import { forgetTabNotesOfOtherLibraries } from "../web/src/data/library-switch.ts";
import { keepDraft, recoverDraft } from "../web/src/reader/note-draft.ts";
import { keepPlace, placeOf } from "../web/src/reader/reading-place.ts";
import { openingOf, rememberedItem } from "../web/src/store/remembered-item.ts";
import { keptGlobals } from "./kept-globals.ts";
import { ITEM, LIBRARY, enter, noteLibraryAsAnotherTab } from "./note-storage.ts";
import { drawn, lastDrawn, openOn, reactPage } from "./react-page.ts";

const { createElement, useLayoutEffect } = await import("react");

type Session = ReturnType<typeof useSessionView>;

const SIGNED_IN = {
  state: "signed-in",
  database: LIBRARY,
  noItems: false,
  spentResetCodeIn: null,
  signIn: "this-sign-in",
} as const;

const SIGNED_OUT = { state: "signed-out", resetWay: "log" } as const;

const READ_AT = { database: LIBRARY, itemId: ITEM } as const;

const PLACE = { index: 3, text: "A passage of the page.", fraction: 0.5, offset: 0 } as const;

const ignored = vi.fn<() => void>();

function Screen({ draws }: Readonly<{ draws: (session: Session) => void }>) {
  const session = useSessionView(ignored, ignored);

  useLayoutEffect(() => {
    draws(session);
  });

  return null;
}

describe("the sign-out of the owner", () => {
  const page = reactPage();

  it("makes this browser forget the Item last read, its place in it and the Note drafts of the library", async (t) => {
    const draws = vi.fn<(session: Session) => void>();
    let session: object = SIGNED_IN;

    t.onTestFinished(keptGlobals(["addEventListener"]));
    Object.defineProperty(globalThis, "addEventListener", { configurable: true, value: ignored });
    vi.spyOn(globalThis, "fetch").mockImplementation(() => Promise.resolve(Response.json(session)));

    const { close } = await openOn(page, createElement(Screen, { draws }));

    await drawn();
    assert.equal(lastDrawn(draws).view.state, "signed-in");
    openingOf(LIBRARY, ITEM).acted();
    keepDraft(LIBRARY, ITEM, { body: "A text the owner typed.", revision: 1 }, null);
    keepPlace(READ_AT, PLACE);

    const finish = lastDrawn(draws).signOut.start()?.finish;

    assert.ok(finish);

    assert.deepEqual(placeOf(READ_AT), PLACE);
    assert.equal(rememberedItem(LIBRARY), ITEM);
    session = SIGNED_OUT;
    finish();
    await drawn();
    await drawn();
    assert.equal(lastDrawn(draws).view.state, "signed-out");
    assert.equal(rememberedItem(LIBRARY), null);
    keepPlace(READ_AT, PLACE);
    assert.equal(sessionStorage.length, 0, "also when the Reader closes after the sign-out");
    assert.equal(signedOutInAnotherTab(), true);
    await close();
    await enter(LIBRARY);
    assert.equal(rememberedItem(LIBRARY), null);
    assert.equal(recoverDraft(LIBRARY, ITEM).draft, null);
  });

  it("makes the other tabs forget the places too", async () => {
    await enter(LIBRARY);
    keepPlace(READ_AT, PLACE);
    forgetTabNotesOfOtherLibraries();
    assert.deepEqual(placeOf(READ_AT), PLACE);
    noteLibraryAsAnotherTab(null);
    forgetTabNotesOfOtherLibraries();
    assert.equal(sessionStorage.length, 0);
  });

  it("leaves the Note drafts alone when a later sign-in has replaced the session its answer belongs to", async (t) => {
    const draws = vi.fn<(session: Session) => void>();

    t.onTestFinished(keptGlobals(["addEventListener"]));
    Object.defineProperty(globalThis, "addEventListener", { configurable: true, value: ignored });
    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(Response.json(SIGNED_IN)),
    );

    const { close } = await openOn(page, createElement(Screen, { draws }));
    onTestFinished(close);

    await drawn();
    keepDraft(LIBRARY, ITEM, { body: "A text the owner typed.", revision: 1 }, null);

    const finish = lastDrawn(draws).signOut.start()?.finish;

    assert.ok(finish);

    lastDrawn(draws).signedIn();
    await drawn();
    finish();
    await drawn();
    assert.equal(lastDrawn(draws).view.state, "signed-in");
    assert.equal(recoverDraft(LIBRARY, ITEM).draft?.body, "A text the owner typed.");
  });
});
