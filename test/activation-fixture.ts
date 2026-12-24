import { mock } from "node:test";
import type { TestContext } from "node:test";

import { OwnerKeyResponseSchema } from "../src/core/contract/access-wire.ts";
import { useActivation } from "../web/src/use-activation.ts";
import { useSessionView } from "../web/src/use-session-view.ts";
import { Instance, ORIGIN } from "./instance.ts";
import { keptGlobals } from "./kept-globals.ts";

const { createElement, useLayoutEffect } = await import("react");

const ignored = mock.fn();

export interface Seen {
  readonly session: ReturnType<typeof useSessionView>;
  readonly activation: ReturnType<typeof useActivation>;
}

export function Screen({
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

export async function owner(t: TestContext) {
  const instance = await Instance.start({ fresh: true });

  t.after(() => instance.close());

  const current = await instance.setUp();
  const issued = await instance.send("POST", "/api/owner-key", { currentKey: current });
  const fresh = OwnerKeyResponseSchema.parse(JSON.parse(issued.body)).ownerKey;

  return { instance, current, fresh };
}

export interface Answers {
  lose: number;
  sent: number;
  gate: Promise<void>;
}

export const storageListeners: Array<(event: Readonly<{ key: string }>) => void> = [];

const listening = (kind: string, listener: (event: Readonly<{ key: string }>) => void) => {
  if (kind === "storage") storageListeners.push(listener);
};

export function browserOf(t: TestContext, instance: Instance, answers: Answers) {
  const jar = { cookie: instance.ownerCookie };

  t.after(keptGlobals(["addEventListener"]));
  storageListeners.length = 0;
  Object.defineProperty(globalThis, "addEventListener", { configurable: true, value: listening });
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

export const quiet = (lose: number): Answers => ({ lose, sent: 0, gate: Promise.resolve() });

export const submit = () => {
  window.document
    .querySelector("form")
    ?.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
};
