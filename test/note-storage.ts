import { afterEach, beforeEach } from "vitest";

import { enterDatabase, forgetDrafts } from "../web/src/data/database-storage.ts";
import { freshStorage } from "./browser-storage.ts";
import { keptGlobals } from "./kept-globals.ts";

export const LIBRARY = "one";

export const ITEM = 7;

export const enter = (database: string) =>
  enterDatabase({ database, startedAt: Date.now() + 1, arrivedAt: Date.now() }, () => true);

const STORES = ["sessionStorage", "localStorage"] as const;

export function noteLibraryAsAnotherTab(database: string | null): void {
  localStorage.setItem("threadsift.database", JSON.stringify({ database, askedAt: Date.now() }));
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
