import { showOtherVersion } from "../base/version-message.ts";
import type { LibraryDatabase } from "../data/database-context.ts";
import { readShelf, swapOlder } from "./shelf-api.ts";
import { NO_SHELF, createShelf } from "./shelf.ts";
import type { ShelfStore } from "./shelf.ts";

export function libraryShelf(
  { name, viewer, recheck }: Pick<LibraryDatabase, "name" | "viewer" | "recheck">,
  deleting: () => ReadonlyArray<number>,
): ShelfStore {
  if (viewer === "visitor") return NO_SHELF;

  return createShelf({
    read: (signal) => readShelf(name, deleting(), signal),
    swap: (request) => swapOlder(name, request),
    replaced: recheck,
    otherVersion: showOtherVersion,
  });
}
