import type { Database } from "../../../core/kernel/database.ts";
import { libraryRead, libraryChanged } from "../../../core/library-hold/library-identity.ts";
import { libraryHoldRead } from "../../../core/library-hold/restore-hold.ts";
import { UninitializedDatabase } from "../../../core/schema/schema.ts";
import { storedIdRead, storedPostIds } from "./x-check-ids.ts";
import { checkRead } from "./x-check-state.ts";

export async function manualInputs(db: Database) {
  const [[identity], hold, [previous], rows] = await db.batch([
    libraryRead(db),
    libraryHoldRead(db),
    checkRead(db, "manual"),
    storedIdRead(db),
  ] as const);

  if (hold.length > 0) return "restoring" as const;
  if (identity === undefined) throw new UninitializedDatabase("database_identity");

  const cursor =
    previous?.state === "failed" && previous.reason === "over-limit" ? previous.cursor : null;

  const previousRun =
    previous?.state === "done" || previous?.state === "failed" ? previous.run : null;

  return { library: identity.value, previousRun, cursor, ids: rows.map(({ id }) => id) };
}

export function afterCursor(
  ids: ReadonlyArray<string>,
  cursor: string | null,
): ReadonlyArray<string> {
  if (cursor === null) return ids;

  return ids.filter(
    (id) => id.length > cursor.length || (id.length === cursor.length && id > cursor),
  );
}

export async function refusedManual(db: Database, library: string) {
  const [[identity], hold] = await db.batch([libraryRead(db), libraryHoldRead(db)] as const);
  if (identity === undefined) throw new UninitializedDatabase("database_identity");
  return hold.length === 0 && identity.value !== library
    ? ("library-changed" as const)
    : ("restoring" as const);
}

export async function manualResult(db: Database, library: string) {
  return (await libraryChanged(db, library)) ? ("library-changed" as const) : undefined;
}

export async function resumedIds(db: Database, cursor: string | null) {
  return afterCursor(await storedPostIds(db), cursor);
}
