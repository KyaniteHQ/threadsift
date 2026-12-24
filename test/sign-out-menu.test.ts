import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { useSessionView } from "../web/src/use-session-view.ts";
import { useSignOut } from "../web/src/use-sign-out.ts";
import { answering, drawnHook } from "./hook-page.ts";
import { keptGlobals } from "./kept-globals.ts";
import { LIBRARY } from "./note-storage.ts";
import { drawn, lastDrawn, openOn, reactPage } from "./react-page.ts";
import { pause, until } from "./until.ts";

const { createElement, useLayoutEffect } = await import("react");

const NO_CONTENT = { status: 204 } as const;

const SIGNED_IN = {
  state: "signed-in",
  database: LIBRARY,
  noItems: false,
  spentResetCodeIn: null,
} as const;

const ignored = mock.fn();

type Form = ReturnType<typeof useSignOut>;

function Menu({
  owner,
  seen,
}: Readonly<{
  owner: Parameters<typeof useSignOut>[0];
  seen: (form: Form) => void;
}>) {
  const form = useSignOut(owner);

  useLayoutEffect(() => {
    seen(form);
  });

  return null;
}

function Page({ open, seen }: Readonly<{ open: boolean; seen: (form: Form) => void }>) {
  const session = useSessionView(ignored, ignored);

  return open ? createElement(Menu, { owner: session.signOut, seen }) : null;
}

describe("the Sign out entry of the menu", () => {
  const page = reactPage();

  it("sends one request however often it is pressed, also after the menu was closed and opened", async (t) => {
    t.after(keptGlobals(["addEventListener"]));
    Object.defineProperty(globalThis, "addEventListener", { configurable: true, value: ignored });

    const logout = mock.fn();
    const answer = Promise.withResolvers<void>();

    answering(t, async (path) => {
      if (path !== "/api/logout") return Response.json(SIGNED_IN);

      logout();
      await answer.promise;

      return new Response(null, NO_CONTENT);
    });

    const seen = mock.fn<(form: Form) => void>();
    const { draw, close } = await openOn(page, createElement(Page, { open: true, seen }));

    await drawn();
    lastDrawn(seen).send(0);
    lastDrawn(seen).send(0);
    await until(() => logout.mock.callCount() === 1);
    await draw(createElement(Page, { open: false, seen }));
    await draw(createElement(Page, { open: true, seen }));
    await until(() => lastDrawn(seen).busy);
    lastDrawn(seen).send(0);
    await pause(50);
    assert.equal(logout.mock.callCount(), 1);
    answer.resolve();
    await until(() => !lastDrawn(seen).busy);
    await close();
  });

  it("sends nothing from a reopened menu while the first request runs, also when that request fails", async (t) => {
    t.after(keptGlobals(["addEventListener"]));
    Object.defineProperty(globalThis, "addEventListener", { configurable: true, value: ignored });

    const logout = mock.fn();
    const failing = Promise.withResolvers<void>();

    answering(t, async (path) => {
      if (path !== "/api/logout") return Response.json(SIGNED_IN);

      logout();
      await failing.promise;

      return new Response(null, { status: 500 });
    });

    const seen = mock.fn<(form: Form) => void>();
    const { draw, close } = await openOn(page, createElement(Page, { open: true, seen }));

    await drawn();
    lastDrawn(seen).send(0);
    await until(() => logout.mock.callCount() === 1);
    await draw(createElement(Page, { open: false, seen }));
    await draw(createElement(Page, { open: true, seen }));
    await until(() => lastDrawn(seen).busy);

    const counted = Promise.withResolvers<void>();

    t.mock.method(navigator.locks, "query", async () => {
      await counted.promise;

      return { held: [], pending: [] };
    });
    lastDrawn(seen).send(0);
    failing.resolve();
    await pause(50);
    counted.resolve();
    await pause(50);
    assert.equal(logout.mock.callCount(), 1);
    await close();
  });

  it("gives the sign-out to one run at a time, and to the next run after a failure", async (t) => {
    t.after(keptGlobals(["addEventListener"]));
    Object.defineProperty(globalThis, "addEventListener", { configurable: true, value: ignored });
    answering(t, () => Response.json(SIGNED_IN));

    const { form, close } = await drawnHook(page, () => useSessionView(ignored, ignored));
    const first = form().signOut.start();

    assert.ok(first);
    assert.equal(form().signOut.start(), null);
    first.fail();
    assert.notEqual(form().signOut.start(), null);
    await close();
  });

  it("drops a count that is still on its way when the menu is closed", async (t) => {
    const logout = mock.fn();
    const counted = Promise.withResolvers<void>();

    answering(t, () => {
      logout();

      return new Response(null, NO_CONTENT);
    });
    t.mock.method(navigator.locks, "query", async () => {
      await counted.promise;

      return { held: [], pending: [] };
    });

    const finish = mock.fn();
    const { form, close } = await drawnHook(page, () =>
      useSignOut({ running: false, start: () => ({ finish, fail: () => {} }) }),
    );

    form().send(0);
    await drawn();
    await close();
    counted.resolve();
    await pause(50);
    assert.equal(logout.mock.callCount(), 0);
    assert.equal(finish.mock.callCount(), 0);
  });

  it("drops a count that is still on its way when the owner presses Cancel", async (t) => {
    const logout = mock.fn();
    const counted = Promise.withResolvers<void>();

    answering(t, () => {
      logout();

      return new Response(null, NO_CONTENT);
    });
    t.mock.method(navigator.locks, "query", async () => {
      await counted.promise;

      return { held: [], pending: [] };
    });

    const finish = mock.fn();
    const { form, close } = await drawnHook(page, () =>
      useSignOut({ running: false, start: () => ({ finish, fail: () => {} }) }),
    );

    form().send(0);
    await drawn();
    form().cancel();
    counted.resolve();
    await pause(50);
    assert.equal(logout.mock.callCount(), 0);
    assert.equal(finish.mock.callCount(), 0);
    assert.equal(form().ask.kind, "cancelled");
    await close();
  });

  it("tells the owner that the sign-out failed, and lets it be tried again", async (t) => {
    const fail = mock.fn();
    const finish = mock.fn();
    const answerWith = answering(t, () => new Response(null, { status: 500 }));
    const { form, close } = await drawnHook(page, () =>
      useSignOut({ running: false, start: () => ({ finish, fail }) }),
    );

    form().send(0);
    await until(() => fail.mock.callCount() === 1);
    assert.equal(finish.mock.callCount(), 0);
    answerWith(() => new Response(null, NO_CONTENT));
    form().send(0);
    await until(() => finish.mock.callCount() === 1);
    await close();
  });
});
