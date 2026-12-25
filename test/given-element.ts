import type { TestContext } from "vitest";

import { keptGlobals } from "./kept-globals.ts";

export function givenElement(t: TestContext): void {
  t.onTestFinished(keptGlobals(["Element"]));
  Object.defineProperty(globalThis, "Element", { configurable: true, value: window.Element });
}
