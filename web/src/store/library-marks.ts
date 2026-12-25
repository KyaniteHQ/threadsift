import type { LibraryDatabase } from "../data/database-context.ts";
import type { ItemWrites } from "./item-writes.ts";
import type { DrawnLibrary } from "./library-deletions.ts";
import { showMarkTrouble } from "./mark-messages.ts";
import { createMarks } from "./marks.ts";
import type { Marks } from "./marks.ts";
import { putReadMark } from "./read-mark-api.ts";

export function libraryMarks(
  { name, recheck }: Pick<LibraryDatabase, "name" | "recheck">,
  writes: ItemWrites,
  drawn: () => DrawnLibrary | null,
): Marks {
  return createMarks((id, request) => putReadMark(name, id, request), writes, {
    answered: (item, origin) => drawn()?.take(item, origin),
    confirm: (id) => {
      void drawn()?.confirm(id);
    },
    missing: () => drawn()?.reload(),
    replaced: recheck,
    tell: showMarkTrouble,
  });
}
