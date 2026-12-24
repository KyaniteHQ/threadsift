import { afterEach, beforeEach } from "node:test";

import { enterDatabase, forgetDrafts } from "../web/src/database-storage.ts";
import { freshStorage } from "./browser-storage.ts";
import { keptGlobals } from "./kept-globals.ts";

export const LIBRARY = "one";

export const ITEM = 7;

export const enter = (database: string) =>
  enterDatabase({ database, startedAt: Date.now() + 1, arrivedAt: Date.now() }, () => true);

export function noteLibraryAsAnotherTab(database: string | null): void {
  localStorage.setItem("threadsift.database", JSON.stringify({ database, askedAt: Date.now() }));
}

const STORES = ["sessionStorage", "localStorage"] as const;

export function refuseAll(name: (typeof STORES)[number]): () => void {
  const allow = keptGlobals([name]);

  Object.defineProperty(globalThis, name, {
    configurable: true,
    get: () => {
      throw new Error("storage refuses");
    },
  });

  return allow;
}

export function withFreshStorage(): void {
  const restore = keptGlobals(STORES);

  beforeEach(async () => {
    freshStorage();
    await enter("other");
    await enter(LIBRARY);
    forgetDrafts(LIBRARY, ITEM);
  });

  afterEach(restore);
}
