import { eq, sql } from "drizzle-orm";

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
import type { ShownLibrary } from "../../../core/library-hold/library-identity.ts";
import { heldBatch, unlessHeld, whileOpen } from "../../../core/library-hold/restore-hold.ts";
import { highlights } from "../../../core/schema/schema.ts";
import { atNoteRevision, highlightNoteOf, oneHighlight } from "./highlights.ts";
import type { HighlightIds } from "./highlights.ts";
import { revisionOf, revisionRead } from "./item-revision-read.ts";
import type { SavedNote } from "./notes.ts";
import { highlightPartAdded, highlightPartsDropped } from "./search-highlights.ts";

export async function saveHighlightNote(
  db: Database,
  ids: HighlightIds,
  request: Readonly<SaveNoteRequest>,
  shown: ShownLibrary,
): Promise<SavedNote> {
  return unlessChangedWhileHeld(
    db,
    shown,
    await whileOpen(() => writtenNote(db, ids, request, shown)),
  );
}

async function writtenNote(
  db: Database,
  ids: HighlightIds,
  request: Readonly<SaveNoteRequest>,
  shown: ShownLibrary,
): Promise<SavedNote> {
  const { itemId, highlightId } = ids;
  const [[row], stands, identity] = await db.batch([
    oneHighlight(db, ids),
    revisionRead(db, itemId),
    libraryRead(db),
  ]);

  if (!readShows(shown, identity)) return LIBRARY_CHANGED;

  if (row === undefined) return unlessHeld(db, { kind: "not-found" });

  const held = highlightNoteOf(row);
  const next: NoteView = {
    body: storedNoteBody(request.body),
    revision: request.revision + 1,
  };

  if (held.revision === next.revision && held.body === next.body) {
    return { kind: "saved", note: held, itemRevision: revisionOf(itemId, stands) };
  }

  if (held.revision !== request.revision) return unlessHeld(db, { kind: "stale", note: held });

  const raised = revisionRead(db, itemId);
  const writes = [
    db
      .update(highlights)
      .set({ note: next.body, noteRevision: next.revision })
      .where(eq(highlights.id, highlightId)),
    raised,
    highlightPartsDropped(db, itemId, [highlightId]),
    highlightPartAdded(db, itemId, highlightId, { exact: row.exact, note: next.body }),
  ];
  const written = await heldBatch(
    db,
    writes,
    sql`${showsLibrary(shown)} and ${atNoteRevision(ids, request.revision)}`,
  );

  if (written === null) return writtenNote(db, ids, request, shown);

  const itemRevision = revisionOf(itemId, resultsOf(writes, written)(raised));

  return { kind: "saved", note: next, itemRevision };
}
