import { and, eq, sql } from "drizzle-orm";

import type { ChangesTally } from "../../../core/contract/export-contract.ts";
import { items, libraryChanges } from "../../../core/schema/schema.ts";
import { within } from "./export-change-slice.ts";
import type { ChangeSlice } from "./export-change-slice.ts";
import { exportRootName, passFolder } from "./export-format.ts";
import { ITEM_CHANGES, ITEM_OF_KEY } from "./library-changes.ts";
import type { ZipFile } from "./zip.ts";

const NOTES_FILE = "newest-notes.txt";

const HEAD = `The library can change while an export runs, so this zip can hold more than one note of an item.
The number of an item is the name of its folder. A restore of this zip uses the newest state by itself.`;

const TAIL = "Every other item has one note, in items/.";

function listed(ids: ReadonlyArray<number>): string {
  return ids.map(String).join(", ");
}

export async function newestNotesFile(
  slice: Readonly<ChangeSlice>,
  { from, ends }: Readonly<Pick<ChangesTally, "from" | "ends">>,
  createdAt: number,
): Promise<ZipFile | null> {
  if (from <= slice.floor) return null;

  const changed = await slice.ports.db
    .select({
      id: ITEM_OF_KEY.as("changed_id"),
      last: sql<number>`max(${libraryChanges.seq})`,
      held: sql<boolean>`${items.id} is not null`.mapWith(Boolean),
    })
    .from(libraryChanges)
    .leftJoin(items, eq(items.id, ITEM_OF_KEY))
    .where(and(within({ from: slice.floor, upto: from }), ITEM_CHANGES))
    .groupBy(ITEM_OF_KEY)
    .orderBy(ITEM_OF_KEY);

  if (changed.length === 0) return null;

  const deleted = changed.flatMap(({ id, held }) => (held ? [] : [id]));
  const newest = ends.flatMap((end, at) => {
    const after = ends[at - 1] ?? 0;
    const ids = changed.flatMap(({ id, last, held }) =>
      held && last > after && last <= end ? [id] : [],
    );

    return ids.length === 0
      ? []
      : [`The newest note is in ${passFolder(at + 1)}items/ for: ${listed(ids)}`];
  });
  const lines = [
    HEAD,
    ...newest,
    ...(deleted.length === 0
      ? []
      : [`Deleted while the export ran, so any note here is old: ${listed(deleted)}`]),
    TAIL,
  ];

  return {
    name: `${exportRootName(createdAt)}/${NOTES_FILE}`,
    bytes: new TextEncoder().encode(`${lines.join("\n\n")}\n`),
  };
}
