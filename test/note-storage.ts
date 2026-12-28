import { afterEach, beforeEach } from "vitest";

import { enterDatabase } from "../web/src/data/library-switch.ts";
import { forgetDraft } from "../web/src/data/note-drafts.ts";
import { freshStorage } from "./browser-storage.ts";
import { keptGlobals } from "./kept-globals.ts";

export const LIBRARY = "one";

export const ITEM = 7;

export const enter = (database: string) =>
  enterDatabase({ database, startedAt: Date.now() + 1, arrivedAt: Date.now() }, () => true);

const STORES = ["sessionStorage", "localStorage"] as const;

export function noteLibraryAsAnotherTab(database: string | null, enteredAt = Date.now()): void {
  localStorage.setItem("threadsift.database", JSON.stringify({ database, enteredAt }));
}

export function withFreshStorage(): void {
  const restore = keptGlobals(STORES);

  beforeEach(async () => {
    freshStorage();
    await enter("other");
    await enter(LIBRARY);
    forgetDraft(LIBRARY, ITEM);
  });

  afterEach(restore);
}
