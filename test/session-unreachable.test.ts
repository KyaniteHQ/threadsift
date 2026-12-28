import assert from "node:assert/strict";

import { it } from "vitest";

import { UNREACHABLE, reduceSession, startSession } from "../web/src/data/session-state.ts";
import type { View } from "../web/src/data/session-state.ts";

type Flow = ReturnType<typeof startSession>;

const LIBRARY: View = {
  state: "signed-in",
  database: "library",
  noItems: false,
  spentResetCodeIn: null,
  signIn: "this-sign-in",
};

function answered(flow: Flow, view: View, at: number): Flow {
  const check = new AbortController();
  const checking = reduceSession(flow, { kind: "check", check });

  return reduceSession(checking, { kind: "answer", check, view, startedAt: at, arrivedAt: at + 1 });
}

it("a session check that cannot reach the Instance keeps an open Library on the screen", () => {
  const open = answered(startSession(), LIBRARY, 10);
  const lost = answered(open, UNREACHABLE, 20);

  assert.deepEqual([lost.view, lost.mount], [LIBRARY, open.mount]);
  assert.deepEqual(answered(startSession(), UNREACHABLE, 10).view, UNREACHABLE);
});
