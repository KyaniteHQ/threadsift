import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import type { TestContext } from "node:test";

import { call } from "../web/src/calls.ts";
import { settleActivation } from "../web/src/held-activation.ts";
import { Screen, browserOf, formShown, owner, submit } from "./activation-fixture.ts";
import type { Answers, Seen } from "./activation-fixture.ts";
import { noteLibraryAsAnotherTab, withFreshStorage } from "./note-storage.ts";
import { lastDrawn, openOn, reactPage } from "./react-page.ts";
import { pause, until } from "./until.ts";

const { createElement } = await import("react");

const signedOutPage = (draws: ReturnType<typeof mock.fn<(seen: Seen) => void>>) =>
  until(() => lastDrawn(draws).session.view.state === "signed-out");

describe("a 401 that comes before the activation answer is lost", () => {
  const page = reactPage();

  withFreshStorage();

  async function sending(t: TestContext) {
    const { instance, fresh } = await owner(t);
    const gated = Promise.withResolvers<void>();
    const answers: Answers = { lose: 1, sent: 0, gate: gated.promise, down: false, checked: 0 };
    const jar = browserOf(t, instance, answers);
    const draws = mock.fn<(seen: Seen) => void>();
    const done = mock.fn();
    const { close } = await openOn(page, createElement(Screen, { draws, ownerKey: fresh, done }));

    t.after(close);
    await formShown();
    submit();
    await until(() => answers.sent === 1);

    return { instance, fresh, jar, draws, done, answers, release: gated.resolve };
  }

  it("sends the activation once more before the sign-in page may replace the key", async (t) => {
    const { instance, fresh, draws, done, answers, release } = await sending(t);
    assert.equal((await call("GET", "/api/tokens")).status, 401);
    release();
    await until(() => done.mock.callCount() === 1);
    assert.equal(answers.sent, 2);
    assert.equal(lastDrawn(draws).session.view.state, "signed-in");
    assert.equal((await call("GET", "/api/tokens")).status, 200);
    assert.equal((await instance.send("POST", "/api/login", { key: fresh })).status, 204);
  });

  it("sends it once more for several 401s at once, not once for each", async (t) => {
    const { draws, done, answers, release } = await sending(t);
    const early = await Promise.all([
      call("GET", "/api/tokens"),
      call("GET", "/api/items"),
      call("GET", "/api/tokens"),
    ]);

    assert.deepEqual(
      early.map(({ status }) => status),
      [401, 401, 401],
    );
    release();
    await until(() => done.mock.callCount() === 1);
    await pause(50);
    assert.equal(answers.sent, 2);
    assert.equal(done.mock.callCount(), 1);
    assert.equal(lastDrawn(draws).session.view.state, "signed-in");
  });

  it("leads to the sign-in page, with no second send, when the sign-out began while the first send was still running", async (t) => {
    const { draws, done, answers, release } = await sending(t);

    assert.equal((await call("GET", "/api/tokens")).status, 401);
    lastDrawn(draws).session.signOut.start();
    release();
    await signedOutPage(draws);
    assert.equal(answers.sent, 1);
    assert.equal(done.mock.callCount(), 0);
  });

  it("leads to the sign-in page, with no second send, when another tab signed out while the first send was still running", async (t) => {
    const { draws, done, answers, release } = await sending(t);

    assert.equal((await call("GET", "/api/tokens")).status, 401);
    noteLibraryAsAnotherTab(null);
    release();
    await signedOutPage(draws);
    assert.equal(answers.sent, 1);
    assert.equal(done.mock.callCount(), 0);
  });

  it("leads to the sign-in page, with no send, for a 401 when another tab had already signed out", async (t) => {
    const { draws, answers, release } = await sending(t);

    release();
    await until(() => lastDrawn(draws).activation?.activation === "unconfirmed");
    noteLibraryAsAnotherTab(null);
    assert.equal((await call("GET", "/api/tokens")).status, 401);
    await signedOutPage(draws);
    assert.equal(answers.sent, 1);
  });

  it("recovers on a later 401 after a sign-out failed with no 401 in between, and sends nothing more for a 401 during the retry", async (t) => {
    const { draws, done, answers, release } = await sending(t);

    answers.lose = 2;
    lastDrawn(draws).session.signOut.start()?.fail();
    assert.equal((await call("GET", "/api/tokens")).status, 401);

    const retrying = Promise.withResolvers<void>();

    release();
    answers.gate = retrying.promise;
    await until(() => answers.sent === 2);
    assert.equal((await call("GET", "/api/items")).status, 401);
    retrying.resolve();
    await signedOutPage(draws);
    assert.equal(answers.sent, 2);
    assert.equal(done.mock.callCount(), 0);
  });

  it("sends nothing more once the recovery succeeded, also while the reveal is still there", async (t) => {
    const { done, answers, release } = await sending(t);

    assert.equal((await call("GET", "/api/tokens")).status, 401);
    release();
    await until(() => done.mock.callCount() === 1);
    assert.equal(answers.sent, 2);
    assert.equal(await settleActivation(), false);
    assert.equal(answers.sent, 2);
    assert.equal(done.mock.callCount(), 1);
  });

  it("sends nothing more after a sign-out stopped the recovery and then failed, when the session check cannot be reached", async (t) => {
    const { draws, answers, release } = await sending(t);

    answers.down = true;
    assert.equal((await call("GET", "/api/tokens")).status, 401);

    const run = lastDrawn(draws).session.signOut.start();

    release();
    await until(() => answers.checked === 1);
    await until(() => lastDrawn(draws).activation?.activation === "unconfirmed");
    assert.equal(answers.sent, 1);
    run?.fail();
    assert.equal((await call("GET", "/api/tokens")).status, 401);
    await until(() => answers.checked === 2 || answers.sent > 1);
    await pause(100);
    assert.equal(answers.sent, 1);
    assert.equal(lastDrawn(draws).session.view.state, "signed-in");
  });

  it("runs once for each press of the owner when the session check cannot be reached", async (t) => {
    const { draws, done, answers, release } = await sending(t);

    answers.lose = 2;
    answers.down = true;
    assert.equal((await call("GET", "/api/tokens")).status, 401);
    release();
    await until(() => answers.sent === 2);
    await pause(100);
    assert.equal((await call("GET", "/api/tokens")).status, 401);
    assert.equal((await call("GET", "/api/items")).status, 401);
    await pause(100);
    assert.equal(answers.sent, 2);
    assert.equal(done.mock.callCount(), 0);
    assert.equal(lastDrawn(draws).session.view.state, "signed-in");
    answers.lose = 1;
    await until(() => lastDrawn(draws).activation?.activation === "unconfirmed");
    submit();
    await until(() => answers.sent === 3);
    assert.equal((await call("GET", "/api/tokens")).status, 401);
    await until(() => done.mock.callCount() === 1);
    assert.equal(answers.sent, 4);
  });
});
