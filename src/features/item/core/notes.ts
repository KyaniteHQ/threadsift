import { eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { storedNoteBody } from "../../../core/contract/note-contract.ts";
import type { NoteView, SaveNoteRequest } from "../../../core/contract/note-contract.ts";
import { resultsOf } from "../../../core/kernel/batch-results.ts";
import type { Database } from "../../../core/kernel/database.ts";
import {
  LIBRARY_CHANGED,
  libraryRead,
  readShows,
  showsLibrary,
  unlessChangedWhileHeld,
} from "../../../core/library-hold/library-identity.ts";
import type { LibraryChanged, ShownLibrary } from "../../../core/library-hold/library-identity.ts";
import { heldBatch, whileOpen } from "../../../core/library-hold/restore-hold.ts";
import type { Closed } from "../../../core/library-hold/restore-hold.ts";
import { items, notes } from "../../../core/schema/schema.ts";
import { STALE } from "../../../core/vault-queue/vault-stale.ts";
import { revisionOf, revisionRead } from "./item-revision-read.ts";
import { notePartWrites } from "./search.ts";

type SavedNote =
  | { readonly kind: "saved"; readonly note: NoteView; readonly itemRevision: number }
  | { readonly kind: "stale"; readonly note: NoteView }
  | { readonly kind: "no-item" }
  | LibraryChanged
  | Closed;

const NEVER_SAVED: NoteView = { body: null, revision: 0 };

export function noteRows(db: Database, itemId: number) {
  return db
    .select({ body: notes.body, revision: notes.revision })
    .from(notes)
    .where(eq(notes.itemId, itemId));
}

export function noteViewOf(row: Readonly<NoteView> | undefined): NoteView {
  return row ?? NEVER_SAVED;
}

function revisionHolds(itemId: number, revision: number, shown: ShownLibrary): SQL {
  return sql`${showsLibrary(shown)} and exists (select 1 from ${items} where ${items.id} = ${itemId}) and coalesce((select ${notes.revision} from ${notes} where ${notes.itemId} = ${itemId}), 0) = ${revision}`;
}

function noteUpsert(db: Database, itemId: number, { body, revision }: Readonly<NoteView>) {
  const now = Date.now();

  return db
    .insert(notes)
    .values({ itemId, body, revision, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({ target: notes.itemId, set: { body, revision, updatedAt: now } });
}

export async function saveNote(
  db: Database,
  itemId: number,
  request: Readonly<SaveNoteRequest>,
  shown: ShownLibrary,
): Promise<SavedNote> {
  return unlessChangedWhileHeld(
    db,
    shown,
    await whileOpen(() => writtenNote(db, itemId, request, shown)),
  );
}

async function writtenNote(
  db: Database,
  itemId: number,
  { body, revision }: Readonly<SaveNoteRequest>,
  shown: ShownLibrary,
): Promise<SavedNote> {
  const item = eq(items.id, itemId);
  const next: NoteView = { body: storedNoteBody(body), revision: revision + 1 };
  const changed = sql`(select ${notes.body} from ${notes} where ${notes.itemId} = ${itemId}) is not ${next.body}`;
  const raised = revisionRead(db, itemId);
  const writes = [
    ...STALE.itemChanged(db, sql`${item} and ${changed}`),
    noteUpsert(db, itemId, next),
    raised,
    ...notePartWrites(db, item, next.body),
  ];
  const written = await heldBatch(db, writes, revisionHolds(itemId, revision, shown));

  if (written !== null) {
    const itemRevision = revisionOf(itemId, resultsOf(writes, written)(raised));

    return { kind: "saved", note: next, itemRevision };
  }

  const [[held], [current], identity] = await db.batch([
    db.select({ id: items.id }).from(items).where(item),
    noteRows(db, itemId),
    libraryRead(db),
  ]);

  if (!readShows(shown, identity)) return LIBRARY_CHANGED;

  return held === undefined ? { kind: "no-item" } : { kind: "stale", note: noteViewOf(current) };
}
