import assert from "node:assert/strict";

import { describe, it, vi, onTestFinished } from "vitest";

import { useSessionView } from "../web/src/app/use-session-view.ts";
import { signedOutInAnotherTab } from "../web/src/data/entered-library.ts";
import { readFingerprint, writeFingerprint } from "../web/src/data/library-entries.ts";
import { keptGlobals } from "./kept-globals.ts";
import { LIBRARY, enter } from "./library-storage.ts";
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

const SIGNED_OUT = { state: "signed-out", resetWay: "log", passkey: false } as const;

const RESTORE = 3;

const FINGERPRINT = "the zip that this browser uploads";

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

  it("makes this browser forget the Restore it was uploading", async (t) => {
    const draws = vi.fn<(session: Session) => void>();
    let session: object = SIGNED_IN;

    t.onTestFinished(keptGlobals(["addEventListener"]));
    Object.defineProperty(globalThis, "addEventListener", { configurable: true, value: ignored });
    vi.spyOn(globalThis, "fetch").mockImplementation(() => Promise.resolve(Response.json(session)));

    const { close } = await openOn(page, createElement(Screen, { draws }));

    await drawn();
    assert.equal(lastDrawn(draws).view.state, "signed-in");
    assert.equal(writeFingerprint(LIBRARY, RESTORE, FINGERPRINT), true);

    const finish = lastDrawn(draws).signOut.start()?.finish;

    assert.ok(finish);

    assert.equal(readFingerprint(LIBRARY, RESTORE), FINGERPRINT);
    session = SIGNED_OUT;
    finish();
    await drawn();
    await drawn();
    assert.equal(lastDrawn(draws).view.state, "signed-out");
    assert.equal(readFingerprint(LIBRARY, RESTORE), null);
    assert.equal(writeFingerprint(LIBRARY, RESTORE, FINGERPRINT), false, "after the sign-out");
    assert.equal(signedOutInAnotherTab(), true);
    await close();
    await enter(LIBRARY);
    assert.equal(readFingerprint(LIBRARY, RESTORE), null);
  });

  it("leaves the Restore alone when a later sign-in has replaced the session its answer belongs to", async (t) => {
    const draws = vi.fn<(session: Session) => void>();

    t.onTestFinished(keptGlobals(["addEventListener"]));
    Object.defineProperty(globalThis, "addEventListener", { configurable: true, value: ignored });
    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(Response.json(SIGNED_IN)),
    );

    const { close } = await openOn(page, createElement(Screen, { draws }));
    onTestFinished(close);

    await drawn();
    writeFingerprint(LIBRARY, RESTORE, FINGERPRINT);

    const finish = lastDrawn(draws).signOut.start()?.finish;

    assert.ok(finish);

    lastDrawn(draws).signedIn();
    await drawn();
    finish();
    await drawn();
    assert.equal(lastDrawn(draws).view.state, "signed-in");
    assert.equal(readFingerprint(LIBRARY, RESTORE), FINGERPRINT);
  });
});
