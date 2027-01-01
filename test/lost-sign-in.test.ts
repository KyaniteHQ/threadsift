import assert from "node:assert/strict";

import { describe, it, vi, onTestFinished } from "vitest";

import { useSessionView } from "../web/src/app/use-session-view.ts";
import { LOGIN } from "../web/src/base/access-text.ts";
import { lostSignInText } from "../web/src/base/lost-sign-in.ts";
import { logIn } from "../web/src/data/access-api.ts";
import { fetchStandIn } from "./fetch-stand-in.ts";
import { Instance, ORIGIN } from "./instance.ts";
import { keptGlobals } from "./kept-globals.ts";
import { drawn, lastDrawn, openOn, reactPage } from "./react-page.ts";
import { until } from "./until.ts";

const { createElement, useLayoutEffect } = await import("react");

type Session = ReturnType<typeof useSessionView>;

const ignored = vi.fn<() => void>();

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

function addressOf(address: string): void {
  onTestFinished(keptGlobals(["addEventListener", "location"]));
  Object.defineProperty(globalThis, "addEventListener", { configurable: true, value: ignored });
  Object.defineProperty(globalThis, "location", { configurable: true, value: new URL(address) });
}

async function browserAt(address: string) {
  const instance = await Instance.start({ fresh: true });

  onTestFinished(() => instance.close());

  const key = await instance.setUp();
  const browser = {
    cookie: "",
    keeps: false,
    down: false,
    gate: Promise.resolve(),
    asked: 0,
    open: 0,
  };

  addressOf(address);
  fetchStandIn(async (path, init) => {
    const { gate } = browser;
    const checks = path === "/api/session" ? 1 : 0;

    browser.asked += checks;
    browser.open += checks;

    const headers = new Headers(init.headers);

    headers.set("origin", ORIGIN);
    if (browser.cookie !== "") headers.set("cookie", browser.cookie);

    const response = await instance.fetch(path, { ...init, headers });
    const [set] = response.headers.getSetCookie();

    if (set !== undefined && browser.keeps) browser.cookie = set.split(";")[0] ?? "";

    if (path !== "/api/session") return response;

    await gate;
    browser.open -= 1;

    if (browser.down) throw new TypeError("unreachable");

    return response;
  });

  return { instance, key, browser };
}

describe("the sign-in page after an accepted sign-in that the browser did not keep", () => {
  const page = reactPage();

  async function opened() {
    const { instance, key, browser } = await browserAt("http://reading.home");
    const draws = vi.fn<(session: Session) => void>();
    const { close } = await openOn(page, createElement(Screen, { draws }));

    onTestFinished(close);

    const settled = async (asked: number, held = 0): Promise<ReadonlyArray<unknown>> => {
      await until(() => browser.asked > asked && browser.open === held);

      const checks = browser.asked;

      await drawn();
      await drawn();

      if (browser.asked > checks) return settled(checks, held);

      const { view, loginNotice } = lastDrawn(draws);

      return [view.state, loginNotice];
    };

    const after = (act: (session: Session) => void, held = 0) => {
      const { asked } = browser;

      act(lastDrawn(draws));

      return settled(asked, held);
    };

    const signIn = async () => {
      assert.deepEqual(await logIn(key), { kind: "ok" });

      return after(({ signedIn }) => {
        signedIn();
      });
    };

    assert.deepEqual(await settled(0), ["signed-out", undefined]);

    return { instance, key, browser, draws, settled, after, signIn };
  }

  it("says so until a sign-in holds, also after another check", async () => {
    const { browser, after, signIn } = await opened();

    assert.deepEqual(await signIn(), ["signed-out", LOGIN.lostOverHttp]);
    assert.deepEqual(await after(checked), ["signed-out", LOGIN.lostOverHttp]);
    browser.keeps = true;
    assert.deepEqual(await signIn(), ["signed-in", undefined]);
  });

  it("stays silent when a kept sign-in ends, when the owner signs out and when no answer came", async () => {
    const { instance, browser, after, signIn } = await opened();

    browser.keeps = true;
    assert.deepEqual(await signIn(), ["signed-in", undefined]);
    assert.equal((await instance.send("POST", "/api/logout/all")).status, 204);
    assert.deepEqual(await after(checked), ["signed-out", undefined]);
    assert.deepEqual(await signIn(), ["signed-in", undefined]);
    browser.cookie = "";
    assert.deepEqual(
      await after(({ signOut }) => {
        signOut.start()?.finish("Other browsers may still be signed in.");
      }),
      ["signed-out", "Other browsers may still be signed in."],
    );
    browser.down = true;
    assert.deepEqual(await signIn(), ["unreachable", undefined]);
    browser.down = false;
    browser.cookie = "";
    assert.deepEqual(await after(checked), ["signed-out", undefined]);
  });

  it("ignores the answer that a later check has overtaken", async () => {
    const { key, browser, draws, settled, after } = await opened();
    const held = Promise.withResolvers<void>();

    browser.gate = held.promise;
    lastDrawn(draws).signedIn();
    browser.gate = Promise.resolve();
    browser.keeps = true;
    assert.deepEqual(await logIn(key), { kind: "ok" });
    assert.deepEqual(await after(checked, 1), ["signed-in", undefined]);
    held.resolve();
    assert.deepEqual(await settled(0), ["signed-in", undefined]);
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
