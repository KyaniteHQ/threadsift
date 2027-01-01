import assert from "node:assert/strict";

import { describe, it, vi, onTestFinished } from "vitest";

import { useSessionView } from "../web/src/app/use-session-view.ts";
import { LOGIN } from "../web/src/base/access-text.ts";
import { lostSignInText } from "../web/src/base/lost-sign-in.ts";
import { keptGlobals } from "./kept-globals.ts";
import { LIBRARY } from "./library-storage.ts";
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

const ignored = vi.fn<() => void>();

const accepted = ({ signedIn }: Session): void => {
  signedIn();
};

const checked = ({ refresh }: Session): void => {
  refresh();
};

function Screen({ draws }: Readonly<{ draws: (session: Session) => void }>) {
  const session = useSessionView(ignored, ignored);

  useLayoutEffect(() => {
    draws(session);
  });

  return null;
}

describe("the sign-in page after an accepted sign-in that the browser did not keep", () => {
  const page = reactPage();

  async function opened() {
    const draws = vi.fn<(session: Session) => void>();
    const browser: { session: object | null } = { session: SIGNED_OUT };

    onTestFinished(keptGlobals(["addEventListener", "location"]));
    Object.defineProperty(globalThis, "addEventListener", { configurable: true, value: ignored });
    Object.defineProperty(globalThis, "location", {
      configurable: true,
      value: new URL("http://reading.home"),
    });
    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      browser.session === null
        ? Promise.reject(new TypeError("unreachable"))
        : Promise.resolve(Response.json(browser.session)),
    );

    const { close } = await openOn(page, createElement(Screen, { draws }));

    onTestFinished(close);

    const after = async (act: (session: Session) => void, answer: object | null) => {
      browser.session = answer;
      act(lastDrawn(draws));
      await drawn();
      await drawn();

      const { view, loginNotice } = lastDrawn(draws);

      return [view.state, loginNotice];
    };

    await drawn();

    return after;
  }

  it("says so until the next sign-in holds, also after another check", async () => {
    const after = await opened();

    assert.deepEqual(await after(checked, SIGNED_OUT), ["signed-out", undefined]);
    assert.deepEqual(await after(accepted, SIGNED_OUT), ["signed-out", LOGIN.lostOverHttp]);
    assert.deepEqual(await after(checked, SIGNED_OUT), ["signed-out", LOGIN.lostOverHttp]);
    assert.deepEqual(await after(accepted, SIGNED_IN), ["signed-in", undefined]);
    assert.deepEqual(
      await after((session) => {
        accepted(session);
        checked(session);
      }, SIGNED_OUT),
      ["signed-out", undefined],
      "the answer of a later check",
    );
  });

  it("stays silent when a kept sign-in ends, when the owner signs out and when no answer came", async () => {
    const after = await opened();

    assert.deepEqual(await after(accepted, SIGNED_IN), ["signed-in", undefined]);
    assert.deepEqual(await after(checked, SIGNED_OUT), ["signed-out", undefined]);
    assert.deepEqual(await after(accepted, SIGNED_IN), ["signed-in", undefined]);
    assert.deepEqual(
      await after(({ signOut }) => {
        signOut.start()?.finish("Other browsers may still be signed in.");
      }, SIGNED_OUT),
      ["signed-out", "Other browsers may still be signed in."],
    );
    assert.deepEqual(await after(accepted, null), ["unreachable", undefined]);
    assert.deepEqual(await after(checked, SIGNED_OUT), ["signed-out", undefined]);
  });

  it("names a step that helps at this address", () => {
    for (const [address, text] of [
      ["http://127.0.0.1:8080", LOGIN.lostOnLoopback],
      ["http://localhost:8080", LOGIN.lostOnLoopback],
      ["http://[::1]:8080", LOGIN.lostOnLoopback],
      ["http://reading.home", LOGIN.lostOverHttp],
      ["http://192.168.1.4:8080", LOGIN.lostOverHttp],
      ["https://reading.example", LOGIN.lostOverHttps],
    ] as const) {
      assert.equal(lostSignInText(new URL(address)), text, address);
    }
  });
});
