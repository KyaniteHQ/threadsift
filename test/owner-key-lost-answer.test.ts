import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import type { TestContext } from "node:test";

import { OwnerKeyResponseSchema } from "../src/core/contract/access-wire.ts";
import { call } from "../web/src/calls.ts";
import { useActivation } from "../web/src/use-activation.ts";
import { useSessionView } from "../web/src/use-session-view.ts";
import { Instance, ORIGIN } from "./instance.ts";
import { keptGlobals } from "./kept-globals.ts";
import { drawn, lastDrawn, openOn, reactPage } from "./react-page.ts";
import { pause, until } from "./until.ts";

const { createElement, useLayoutEffect } = await import("react");

const ignored = mock.fn();

interface Seen {
  readonly session: ReturnType<typeof useSessionView>;
  readonly activation: ReturnType<typeof useActivation>;
}

function Screen({
  draws,
  ownerKey,
  done,
  saved = true,
}: Readonly<{
  draws: (seen: Seen) => void;
  ownerKey: string;
  done: () => void;
  saved?: boolean;
}>) {
  const session = useSessionView(ignored, ignored);
  const activation = useActivation(ownerKey, done, false, saved);

  useLayoutEffect(() => {
    draws({ session, activation });
  });

  return createElement("form", { onSubmit: activation.onSubmit });
}

async function owner(t: TestContext) {
  const instance = await Instance.start({ fresh: true });

  t.after(() => instance.close());

  const current = await instance.setUp();
  const issued = await instance.send("POST", "/api/owner-key", { currentKey: current });
  const fresh = OwnerKeyResponseSchema.parse(JSON.parse(issued.body)).ownerKey;

  return { instance, current, fresh };
}

interface Answers {
  lose: number;
  sent: number;
  gate: Promise<void>;
}

function browserOf(t: TestContext, instance: Instance, answers: Answers) {
  const jar = { cookie: instance.ownerCookie };

  t.after(keptGlobals(["addEventListener"]));
  Object.defineProperty(globalThis, "addEventListener", { configurable: true, value: ignored });
  t.mock.method(globalThis, "fetch", async (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);

    headers.set("cookie", jar.cookie);
    headers.set("origin", ORIGIN);

    const response = await instance.fetch(path, { ...init, headers });
    const set = response.headers.getSetCookie()[0];

    if (path === "/api/owner-key/activate") {
      answers.sent += 1;

      if (answers.lose > 0) {
        answers.lose -= 1;
        await answers.gate;
        throw new TypeError("the answer was lost");
      }
    }

    if (set !== undefined) jar.cookie = set.split(";")[0] ?? jar.cookie;

    return response;
  });

  return jar;
}

const quiet = (lose: number): Answers => ({ lose, sent: 0, gate: Promise.resolve() });

describe("the activation of an owner key", () => {
  const page = reactPage();

  it("sends nothing until the owner confirms that the key is saved", async (t) => {
    const { instance, fresh } = await owner(t);
    const answers = quiet(0);
    const draws = mock.fn<(seen: Seen) => void>();
    const done = mock.fn();

    browserOf(t, instance, answers);

    const { close } = await openOn(
      page,
      createElement(Screen, { draws, ownerKey: fresh, done, saved: false }),
    );

    t.after(close);
    page
      .querySelector("form")
      ?.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await drawn();
    assert.equal(lastDrawn(draws).activation.activation, "ready");
    assert.equal(done.mock.callCount(), 0);
    assert.equal((await instance.send("POST", "/api/login", { key: fresh })).status, 403);
  });
});

const submit = () => {
  window.document
    .querySelector("form")
    ?.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
};

describe("an owner key whose activation answer was lost", () => {
  const page = reactPage();

  async function lostAnswer(t: TestContext) {
    const { instance, current, fresh } = await owner(t);
    const answers = quiet(1);
    const jar = browserOf(t, instance, answers);
    const draws = mock.fn<(seen: Seen) => void>();
    const done = mock.fn();
    const props = { draws, ownerKey: fresh, done };
    const { draw, close } = await openOn(page, createElement(Screen, props));

    t.after(close);
    await drawn();
    assert.equal(lastDrawn(draws).session.view.state, "signed-in");
    submit();
    await drawn();
    assert.equal(lastDrawn(draws).activation.activation, "unconfirmed");

    return { instance, current, fresh, jar, draws, done, answers, draw, props };
  }

  it("keeps the tab signed in when the next request answers 401", async (t) => {
    const { instance, fresh, jar, draws, done } = await lostAnswer(t);
    const stale = jar.cookie;

    assert.equal((await call("GET", "/api/tokens")).status, 401);
    await drawn();
    await drawn();
    assert.equal(done.mock.callCount(), 1);
    assert.equal(lastDrawn(draws).session.view.state, "signed-in");
    assert.notEqual(jar.cookie, stale);
    assert.equal((await call("GET", "/api/tokens")).status, 200);
    assert.equal((await instance.send("POST", "/api/login", { key: fresh })).status, 204);
  });

  it("goes to the sign-in page when the Instance refuses the key on the second try", async (t) => {
    const { instance, fresh, draws, done } = await lostAnswer(t);
    assert.equal((await instance.send("POST", "/api/login", { key: fresh })).status, 204);

    const issued = await instance.send("POST", "/api/owner-key", { currentKey: fresh });
    const newer = OwnerKeyResponseSchema.parse(JSON.parse(issued.body)).ownerKey;

    assert.equal(
      (await instance.send("POST", "/api/owner-key/activate", { key: newer })).status,
      204,
    );
    assert.equal((await call("GET", "/api/tokens")).status, 401);
    await drawn();
    await drawn();
    assert.equal(done.mock.callCount(), 0);
    assert.equal(lastDrawn(draws).session.view.state, "signed-out");
  });
  it("does not send the activation again after the owner takes the tick away", async (t) => {
    const { draws, done, answers, draw, props } = await lostAnswer(t);

    await draw(createElement(Screen, { ...props, saved: false }));
    assert.equal((await call("GET", "/api/tokens")).status, 401);
    await drawn();
    await drawn();
    assert.equal(answers.sent, 1);
    assert.equal(done.mock.callCount(), 0);
    assert.equal(lastDrawn(draws).session.view.state, "signed-out");
  });

  it("does not send the activation again once an explicit sign-out has begun", async (t) => {
    const { draws, done, answers } = await lostAnswer(t);

    lastDrawn(draws).session.startSignOut();
    assert.equal((await call("GET", "/api/tokens")).status, 401);
    await drawn();
    await drawn();
    assert.equal(answers.sent, 1);
    assert.equal(done.mock.callCount(), 0);
  });
});

describe("a 401 that comes before the activation answer is lost", () => {
  const page = reactPage();

  async function sending(t: TestContext) {
    const { instance, fresh } = await owner(t);
    const gated = Promise.withResolvers<void>();
    const answers: Answers = { lose: 1, sent: 0, gate: gated.promise };
    const jar = browserOf(t, instance, answers);
    const draws = mock.fn<(seen: Seen) => void>();
    const done = mock.fn();
    const { close } = await openOn(page, createElement(Screen, { draws, ownerKey: fresh, done }));

    t.after(close);
    await drawn();
    submit();
    await until(() => answers.sent === 1);

    return { instance, fresh, jar, draws, done, answers, release: gated.resolve };
  }

  it("sends the activation once more before the sign-in page may replace the key", async (t) => {
    const { instance, fresh, draws, done, answers, release } = await sending(t);
    const early = call("GET", "/api/tokens");

    await pause(20);
    release();
    assert.equal((await early).status, 401);
    await until(() => done.mock.callCount() === 1);
    assert.equal(answers.sent, 2);
    assert.equal(lastDrawn(draws).session.view.state, "signed-in");
    assert.equal((await call("GET", "/api/tokens")).status, 200);
    assert.equal((await instance.send("POST", "/api/login", { key: fresh })).status, 204);
  });

  it("sends it once more for several 401s at once, not once for each", async (t) => {
    const { draws, done, answers, release } = await sending(t);
    const early = [
      call("GET", "/api/tokens"),
      call("GET", "/api/items"),
      call("GET", "/api/tokens"),
    ];

    await pause(20);
    release();
    assert.deepEqual(
      (await Promise.all(early)).map(({ status }) => status),
      [401, 401, 401],
    );
    await until(() => done.mock.callCount() === 1);
    await pause(50);
    assert.equal(answers.sent, 2);
    assert.equal(done.mock.callCount(), 1);
    assert.equal(lastDrawn(draws).session.view.state, "signed-in");
  });
});
