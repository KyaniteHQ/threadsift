import assert from "node:assert/strict";

import { vi } from "vitest";
import type { TestContext } from "vitest";

import { OwnerKeyResponseSchema } from "../src/core/contract/access-wire.ts";
import { useSessionView } from "../web/src/app/use-session-view.ts";
import { useActivation } from "../web/src/kit/use-activation.ts";
import { fetchStandIn } from "./fetch-stand-in.ts";
import { Instance, ORIGIN } from "./instance.ts";
import { keptGlobals } from "./kept-globals.ts";
import { until } from "./until.ts";

const { createElement, useLayoutEffect } = await import("react");

const ignored = vi.fn<() => void>();

export interface Seen {
  readonly session: ReturnType<typeof useSessionView>;
  readonly activation: ReturnType<typeof useActivation> | null;
}

interface Props {
  readonly draws: (seen: Seen) => void;
  readonly ownerKey: string;
  readonly done: () => void;
  readonly saved?: boolean;
}

function Reveal({
  session,
  draws,
  ownerKey,
  done,
  saved = true,
}: Readonly<Props & { session: Seen["session"] }>) {
  const activation = useActivation(ownerKey, done, false, saved);

  useLayoutEffect(() => {
    draws({ session, activation });
  });

  return createElement("form", { onSubmit: activation.onSubmit });
}

export function Screen(props: Readonly<Props>) {
  const session = useSessionView(ignored, ignored);
  const signedIn = session.view.state === "signed-in";
  const { draws } = props;

  useLayoutEffect(() => {
    if (!signedIn) draws({ session, activation: null });
  });

  return signedIn ? createElement(Reveal, { ...props, session }) : null;
}

export const formShown = () => until(() => window.document.querySelector("form") !== null);

export async function owner(t: TestContext) {
  const instance = await Instance.start({ fresh: true });

  t.onTestFinished(() => instance.close());

  const current = await instance.setUp();
  const issued = await instance.send("POST", "/api/owner-key", { currentKey: current });

  assert.equal(issued.status, 200, issued.body);

  const fresh = OwnerKeyResponseSchema.parse(JSON.parse(issued.body)).ownerKey;

  return { instance, current, fresh };
}

interface Answers {
  lose: number;
  sent: number;
  gate: Promise<void>;
  down: boolean;
  checked: number;
}

export function browserOf(t: TestContext, instance: Instance, answers: Answers) {
  const jar = { cookie: instance.ownerCookie };

  t.onTestFinished(keptGlobals(["addEventListener"]));
  Object.defineProperty(globalThis, "addEventListener", { configurable: true, value: ignored });
  fetchStandIn(async (path, init) => {
    const headers = new Headers(init.headers);

    headers.set("cookie", jar.cookie);
    headers.set("origin", ORIGIN);

    const response = await instance.fetch(path, { ...init, headers });
    const set = response.headers.getSetCookie()[0];

    if (path === "/api/session" && answers.down) {
      answers.checked += 1;

      throw new TypeError("unreachable");
    }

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

export const quiet = (lose: number): Answers => ({
  lose,
  sent: 0,
  gate: Promise.resolve(),
  down: false,
  checked: 0,
});

export const submit = () => {
  window.document
    .querySelector("form")
    ?.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
};
