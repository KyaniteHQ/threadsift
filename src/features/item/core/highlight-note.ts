import { eq, sql } from "drizzle-orm";

import { storedNoteBody } from "../../../core/contract/note-contract.ts";
import type { NoteView, SaveNoteRequest } from "../../../core/contract/note-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import {
  LIBRARY_CHANGED,
  libraryRead,
  readShows,
  showsLibrary,
  unlessChangedWhileHeld,
} from "../../../core/library-hold/library-identity.ts";
import type { ShownLibrary } from "../../../core/library-hold/library-identity.ts";
import { heldBatch, whileOpen } from "../../../core/library-hold/restore-hold.ts";
import { highlights } from "../../../core/schema/schema.ts";
import { atNoteRevision, highlightNoteOf, oneHighlight } from "./highlights.ts";
import type { HighlightPlace } from "./highlights.ts";
import { revisionOf, revisionRead } from "./item-revision-read.ts";
import type { SavedNote } from "./notes.ts";
import { highlightPartAdded, highlightPartsDropped } from "./search-highlights.ts";

export async function saveHighlightNote(
  db: Database,
  place: HighlightPlace,
  request: Readonly<SaveNoteRequest>,
  shown: ShownLibrary,
): Promise<SavedNote> {
  return unlessChangedWhileHeld(
    db,
    shown,
    await whileOpen(() => writtenNote(db, place, request, shown)),
  );
}

async function writtenNote(
  db: Database,
  place: HighlightPlace,
  request: Readonly<SaveNoteRequest>,
  shown: ShownLibrary,
): Promise<SavedNote> {
  const { itemId, highlightId } = place;
  const [[row], stands, identity] = await db.batch([
    oneHighlight(db, place),
    revisionRead(db, itemId),
    libraryRead(db),
  ]);

  if (!readShows(shown, identity)) return LIBRARY_CHANGED;

  if (row === undefined) return { kind: "not-found" };

  const held = highlightNoteOf(row);
  const next: NoteView = {
    body: storedNoteBody(request.body),
    revision: request.revision + 1,
  };

  if (held.revision === next.revision && held.body === next.body) {
    return { kind: "saved", note: held, itemRevision: revisionOf(itemId, stands) };
  }

  if (held.revision !== request.revision) return { kind: "stale", note: held };

  const written = await heldBatch(
    db,
    [
      db
        .update(highlights)
        .set({ note: next.body, noteRevision: next.revision })
        .where(eq(highlights.id, highlightId)),
      revisionRead(db, itemId),
      highlightPartsDropped(db, itemId, [highlightId]),
      highlightPartAdded(db, itemId, highlightId, { exact: row.exact, note: next.body }),
    ] as const,
    sql`${showsLibrary(shown)} and ${atNoteRevision(place, request.revision)}`,
  );

  if (written === null) return writtenNote(db, place, request, shown);

  const [, raised] = written;

  return { kind: "saved", note: next, itemRevision: revisionOf(itemId, raised) };
}
