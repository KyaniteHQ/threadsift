import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import type { TestContext } from "node:test";

import { call } from "../web/src/calls.ts";
import { Screen, browserOf, formShown, owner, quiet, submit } from "./activation-fixture.ts";
import type { Seen } from "./activation-fixture.ts";
import { drawn, lastDrawn, openOn, reactPage } from "./react-page.ts";

const { createElement } = await import("react");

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
    await formShown();
    page
      .querySelector("form")
      ?.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await drawn();
    assert.equal(lastDrawn(draws).activation?.activation, "ready");
    assert.equal(done.mock.callCount(), 0);
    assert.equal((await instance.send("POST", "/api/login", { key: fresh })).status, 403);
  });
});

describe("an owner key whose activation answer was lost", () => {
  const page = reactPage();

  async function lostAnswer(t: TestContext, lost = 1) {
    const { instance, current, fresh } = await owner(t);
    const answers = quiet(lost);
    const jar = browserOf(t, instance, answers);
    const draws = mock.fn<(seen: Seen) => void>();
    const done = mock.fn();
    const props = { draws, ownerKey: fresh, done };
    const { draw, close } = await openOn(page, createElement(Screen, props));

    t.after(close);
    await drawn();
    await formShown();
    assert.equal(lastDrawn(draws).session.view.state, "signed-in");
    submit();
    await drawn();
    assert.equal(lastDrawn(draws).activation?.activation, "unconfirmed");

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
});
