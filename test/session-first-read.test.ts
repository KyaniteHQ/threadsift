import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { useSessionView } from "../web/src/use-session-view.ts";
import { keptGlobals } from "./kept-globals.ts";
import { noteLibraryAsAnotherTab } from "./note-storage.ts";
import { drawn, lastDrawn, openOn, reactPage } from "./react-page.ts";
import { pause } from "./until.ts";

const { createElement, useLayoutEffect } = await import("react");

type Session = ReturnType<typeof useSessionView>;

const ignored = mock.fn();

function Screen({ draws }: Readonly<{ draws: (session: Session) => void }>) {
  const session = useSessionView(ignored, ignored);

  useLayoutEffect(() => {
    draws(session);
  });

  return null;
}

const signedIn = (database: string) =>
  Response.json({ state: "signed-in", database, noItems: false, spentResetCodeIn: null });

describe("the first session read of a page load", () => {
  const page = reactPage();

  it("is dated from the start of the page, so a library another tab entered since then wins", async (t) => {
    const draws = mock.fn<(session: Session) => void>();
    const answers = ["before-the-restore", "after-the-restore"];
    const asked = t.mock.method(globalThis, "fetch", () =>
      Promise.resolve(signedIn(answers.shift() ?? "after-the-restore")),
    );

    t.after(keptGlobals(["addEventListener"]));
    Object.defineProperty(globalThis, "addEventListener", { configurable: true, value: ignored });
    noteLibraryAsAnotherTab("after-the-restore");
    await pause(5);

    const { close } = await openOn(page, createElement(Screen, { draws }));

    await drawn();
    await drawn();

    const { view } = lastDrawn(draws);

    assert.equal(view.state === "signed-in" && view.database, "after-the-restore");
    assert.equal(asked.mock.callCount(), 2);
    await close();
  });
});
