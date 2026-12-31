import assert from "node:assert/strict";
import { setImmediate as nextTurn } from "node:timers/promises";

import { environmentManager } from "@tanstack/react-query";
import { parseHTML } from "linkedom";
import type { ReactNode } from "react";
import { afterAll, beforeAll, vi } from "vitest";

import type { LibraryDatabase } from "../web/src/data/database-context.ts";
import { keptGlobals } from "./kept-globals.ts";
import { LIBRARY, withFreshStorage } from "./library-storage.ts";

export const DATABASE = {
  viewer: "owner",
  name: LIBRARY,
  noItems: false,
  signIn: null,
  spentResetCodeIn: null,
  mount: 1,
  recheck: vi.fn<() => void>(),
  adopt: () => Promise.resolve(false),
} as const satisfies LibraryDatabase;

export const SIGNED_IN = { ...DATABASE, signIn: "this-sign-in" } as const;

export async function drawn(): Promise<void> {
  await nextTurn();
  await nextTurn();
  await nextTurn();
}

type Draws<Value> = Readonly<{
  mock: Readonly<{ calls: ReadonlyArray<ReadonlyArray<Value>> }>;
}>;

export function lastDrawn<Value>(draws: Draws<Value>): NonNullable<Value> {
  const last = draws.mock.calls.at(-1)?.[0];

  if (last === undefined || last === null) throw new Error("nothing was drawn");

  return last;
}

export async function openOn(page: Readonly<Element>, node: ReactNode) {
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(page);

  const draw = async (next: ReactNode): Promise<void> => {
    root.render(next);
    await drawn();
  };

  await draw(node);

  return {
    draw,
    close: async (): Promise<void> => {
      root.unmount();
      await drawn();
    },
  };
}

type Given = "history" | "setTimeout" | "clearTimeout";

export function giveWindow(name: Given, value: object): void {
  Object.defineProperty(window, name, { configurable: true, value });
}

export function reactPage() {
  const restore = keptGlobals(["window", "document", "Element", "HTMLElement"]);
  const { window, document } = parseHTML("<!doctype html><main></main>");
  const { Element, HTMLElement } = window;
  const page = document.querySelector("main");

  assert.ok(page);
  withFreshStorage();
  environmentManager.setIsServer(() => false);

  beforeAll(() => {
    for (const [name, value] of Object.entries({
      window: { __proto__: window },
      document,
      Element,
      HTMLElement,
    })) {
      Object.defineProperty(globalThis, name, { configurable: true, value });
    }
  });

  afterAll(restore);

  return page;
}
