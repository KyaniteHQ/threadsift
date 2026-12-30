import assert from "node:assert/strict";

import { describe, it, vi, onTestFinished } from "vitest";

import { useSessionView } from "../web/src/app/use-session-view.ts";
import { libraryOf, reduceSession, startSession } from "../web/src/data/session-state.ts";
import { keptGlobals } from "./kept-globals.ts";
import { noteLibraryAsAnotherTab } from "./library-storage.ts";
import { drawn, lastDrawn, openOn, reactPage } from "./react-page.ts";

const { createElement, useLayoutEffect } = await import("react");

type Session = ReturnType<typeof useSessionView>;

const ignored = vi.fn<() => void>();

function Screen({ draws }: Readonly<{ draws: (session: Session) => void }>) {
  const session = useSessionView(ignored, ignored);

  useLayoutEffect(() => {
    draws(session);
  });

  return null;
}

const signedIn = (database: string) =>
  Response.json({
    state: "signed-in",
    database,
    noItems: false,
    spentResetCodeIn: null,
    signIn: "this-sign-in",
  });

const signedOut = () => Response.json({ state: "signed-out", resetWay: "log", passkey: false });

const answered = (database: string, at: number) => (flow: ReturnType<typeof startSession>) => {
  const check = new AbortController();

  return reduceSession(reduceSession(flow, { kind: "check", check }), {
    kind: "answer",
    check,
    view: {
      state: "signed-in",
      database,
      noItems: false,
      spentResetCodeIn: null,
      signIn: "this-sign-in",
    },
    startedAt: at,
    arrivedAt: at + 1,
  });
};

describe("the first session read of a page load", () => {
  const page = reactPage();

  it("shows the sign-in page while another tab holds the storage lock", async (t) => {
    const draws = vi.fn<(session: Session) => void>();
    const held = Promise.withResolvers<void>();
    const holder = navigator.locks.request("threadsift.database", {}, () => held.promise);

    vi.spyOn(globalThis, "fetch").mockImplementation(() => Promise.resolve(signedOut()));
    t.onTestFinished(keptGlobals(["addEventListener"]));
    Object.defineProperty(globalThis, "addEventListener", { configurable: true, value: ignored });

    const { close } = await openOn(page, createElement(Screen, { draws }));
    onTestFinished(close);

    await drawn();
    await drawn();

    const { state } = lastDrawn(draws).view;

    held.resolve();
    await holder;
    assert.equal(state, "signed-out");
  });

  it("asks once when the clock was set back after the browser entered a Library", async (t) => {
    const draws = vi.fn<(session: Session) => void>();
    const asked = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(() => Promise.resolve(signedOut()));

    t.onTestFinished(keptGlobals(["addEventListener"]));
    Object.defineProperty(globalThis, "addEventListener", { configurable: true, value: ignored });
    localStorage.setItem(
      "threadsift.database",
      JSON.stringify({ database: "before", enteredAt: Date.now() + 3_600_000 }),
    );

    const { close } = await openOn(page, createElement(Screen, { draws }));
    onTestFinished(close);

    await drawn();
    await drawn();
    assert.equal(lastDrawn(draws).view.state, "signed-out");
    assert.equal(asked.mock.calls.length, 1);
  });

  it("takes the Library of a later Restore when the clock was set back since it entered", () => {
    const entered = Date.now() + 3_600_000;
    const before = answered("before", entered)(startSession());
    const after = answered("after", Date.now())(before);

    assert.equal(libraryOf(after.view), "after");
  });

  const firstAnswers = [
    { name: "of the Library before it", first: () => signedIn("before-the-restore") },
    { name: "of a signed-out browser", first: signedOut },
  ];

  for (const { name, first } of firstAnswers) {
    it(`gives way to a Library another tab entered since the page started: an answer ${name}`, async (t) => {
      const draws = vi.fn<(session: Session) => void>();
      const answers = [first];
      const asked = vi
        .spyOn(globalThis, "fetch")
        .mockImplementation(() =>
          Promise.resolve(answers.shift()?.() ?? signedIn("after-the-restore")),
        );

      t.onTestFinished(keptGlobals(["addEventListener"]));
      Object.defineProperty(globalThis, "addEventListener", { configurable: true, value: ignored });
      noteLibraryAsAnotherTab("after-the-restore", Date.now() - 1);

      const { close } = await openOn(page, createElement(Screen, { draws }));
      onTestFinished(close);

      await drawn();
      await drawn();

      const { view } = lastDrawn(draws);

      assert.equal(view.state === "signed-in" && view.database, "after-the-restore");
      assert.equal(asked.mock.calls.length, 2);
    });
  }
});
