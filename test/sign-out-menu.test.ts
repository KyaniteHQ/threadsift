import assert from "node:assert/strict";

import { describe, it, vi, onTestFinished } from "vitest";

import { useSignOut } from "../web/src/frame/use-sign-out.ts";
import { answering, drawnHook } from "./hook-page.ts";
import { reactPage } from "./react-page.ts";
import { until } from "./until.ts";

const NO_CONTENT = { status: 204 } as const;

describe("the Sign out entry of the menu", () => {
  const page = reactPage();

  it("tells the owner that the sign-out failed, and lets it be tried again", async (t) => {
    const fail = vi.fn<() => void>();
    const finish = vi.fn<() => void>();
    const answerWith = answering(t, () => new Response(null, { status: 500 }));
    const { form, close } = await drawnHook(page, () =>
      useSignOut({ running: false, start: () => ({ finish, fail }) }),
    );
    onTestFinished(close);

    form().send(0);
    await until(() => fail.mock.calls.length === 1);
    assert.equal(finish.mock.calls.length, 0);
    answerWith(() => new Response(null, NO_CONTENT));
    form().send(0);
    await until(() => finish.mock.calls.length === 1);
  });
});
