import { sharedKeys } from "../../../src/core/contract/look-contract.ts";
import { readStorage } from "../base/storage-change.ts";
import { askEarlyLook, dropEarlyLook } from "./look-api.ts";
import { readCache, storedChoices } from "./look-storage.ts";

let cacheWhenAsked: string | null | undefined = null;

function choicesWait(): boolean {
  return readStorage(() => sharedKeys.some((key) => storedChoices(key).length > 0), null) ?? true;
}

export function askLookEarly(database: string): void {
  if (choicesWait()) return;

  cacheWhenAsked = readCache();
  askEarlyLook(database);
}

export function dropChangedLook(): void {
  if (readCache() !== cacheWhenAsked) dropEarlyLook();
}
