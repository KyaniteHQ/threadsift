import { fileURLToPath } from "node:url";

import { runnerImport } from "vite";
import type { TestContext } from "vitest";

import { keptGlobals } from "./kept-globals.ts";

export async function component<Module>(name: string): Promise<Module> {
  const { NODE_ENV } = process.env;
  const path = fileURLToPath(new URL(`../web/src/${name}`, import.meta.url));
  const { module } = await runnerImport<Module>(path, { configFile: false, logLevel: "error" });

  if (NODE_ENV === undefined) delete process.env["NODE_ENV"];

  return module;
}

export function givenElement(t: TestContext): void {
  t.onTestFinished(keptGlobals(["Element"]));
  Object.defineProperty(globalThis, "Element", { configurable: true, value: window.Element });
}
