import { asc, eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { selectorHolds } from "../../../core/contract/highlight-anchor.ts";
import type {
  CreateHighlightRequest,
  Highlight,
  HighlightTarget,
  HighlightsView,
} from "../../../core/contract/highlight-contract.ts";
import type { NoteView } from "../../../core/contract/note-contract.ts";
import { postMarkdown } from "../../../core/contract/pasted-text-contract.ts";
import { projectText } from "../../../core/contract/text-projection.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import {
  LIBRARY_CHANGED,
  libraryRead,
  readShows,
  unlessChangedWhileHeld,
} from "../../../core/library-hold/library-identity.ts";
import type { LibraryChanged, ShownLibrary } from "../../../core/library-hold/library-identity.ts";
import type { Closed } from "../../../core/library-hold/restore-hold.ts";
import { highlights, items } from "../../../core/schema/schema.ts";
import type { HighlightRow } from "../../../core/schema/schema.ts";
import { existingHighlight, saveHighlight } from "./highlight-save.ts";
import type { SavedHighlight } from "./highlight-save.ts";
import { revisionOf, revisionRead } from "./item-revision-read.ts";
import { POST_TEXT_FILE, postTextOf } from "./post-text.ts";
import { readGeneration } from "./thread-generation.ts";
import { readableBody } from "./thread-read.ts";

interface StoredHighlight {
  readonly kind: "created" | "existing";
  readonly highlight: Highlight;
  readonly itemRevision: number;
}

type CreatedHighlight =
  | StoredHighlight
  | { readonly kind: "no-item" | "no-comment" | "stale" | "mismatch" }
  | LibraryChanged
  | Closed;

type Revisions = Readonly<{ post: number; comments: number | null }>;

function targetOf(row: Readonly<HighlightRow>): HighlightTarget {
  return row.commentId === null ? { kind: "post" } : { kind: "comment", commentId: row.commentId };
}

export function highlightNoteOf({
  note,
  noteRevision,
}: Readonly<Pick<HighlightRow, "note" | "noteRevision">>): NoteView {
  return { body: note, revision: noteRevision };
}

export function highlightOf(row: Readonly<HighlightRow>): Highlight {
  const recorded = {
    id: row.id,
    target: targetOf(row),
    selector: { exact: row.exact, prefix: row.prefix, suffix: row.suffix },
    note: highlightNoteOf(row),
  };

  if (row.status !== "attached") return { ...recorded, status: "unattached" };

  if (row.start === null) {
    throw new Error(`Highlight ${String(row.id)} is attached and has no place`);
  }

  return { ...recorded, status: "attached", start: row.start };
}

export function highlightRows(db: Database, itemId: number) {
  return db
    .select()
    .from(highlights)
    .where(eq(highlights.itemId, itemId))
    .orderBy(asc(highlights.id));
}

export interface HighlightPlace {
  readonly itemId: number;
  readonly highlightId: number;
}

function highlightAt({ itemId, highlightId }: HighlightPlace): SQL {
  return sql`${highlights.id} = ${highlightId} and ${highlights.itemId} = ${itemId}`;
}

export function oneHighlight(db: Database, place: HighlightPlace) {
  return db.select().from(highlights).where(highlightAt(place));
}

export function atNoteRevision(place: HighlightPlace, revision: number): SQL {
  return sql`exists (select 1 from ${highlights} where ${highlightAt(place)} and ${highlights.noteRevision} = ${revision})`;
}

export function highlightsViewOf(
  rows: ReadonlyArray<HighlightRow>,
  revisions: Revisions,
): HighlightsView {
  return { revisions, items: rows.map((row) => highlightOf(row)) };
}

function storedAs(
  kind: StoredHighlight["kind"],
  { row, itemRevision }: SavedHighlight,
): CreatedHighlight {
  return { kind, highlight: highlightOf(row), itemRevision };
}

async function readCreateInputs(
  db: Database,
  itemId: number,
  request: Readonly<CreateHighlightRequest>,
) {
  const { target, revision } = request;
  const [[item], [comment], [known], identity, revised] = await db.batch([
    db
      .select({
        source: items.source,
        generation: items.generation,
        postText: items.postText,
        ...POST_TEXT_FILE,
        comments: readGeneration(items.id),
      })
      .from(items)
      .where(eq(items.id, itemId)),
    readableBody(db, itemId, target.kind === "comment" ? target.commentId : null, revision),
    existingHighlight(db, itemId, request),
    libraryRead(db),
    revisionRead(db, itemId),
  ]);

  return { item, comment, known, identity, revised };
}

export async function createHighlight(
  ports: Readonly<Pick<Ports, "db" | "files">>,
  itemId: number,
  request: Readonly<CreateHighlightRequest>,
  shown: ShownLibrary,
): Promise<CreatedHighlight> {
  const { db } = ports;
  const { target, revision, selector } = request;

  const { item, comment, known, identity, revised } = await readCreateInputs(db, itemId, request);

  if (!readShows(shown, identity)) return LIBRARY_CHANGED;

  if (item === undefined) return { kind: "no-item" };

  const current = target.kind === "post" ? item.generation : item.comments;

  if (current === null) return { kind: "no-comment" };

  if (current !== revision) return { kind: "stale" };

  const text =
    target.kind === "comment"
      ? (comment?.body ?? null)
      : postMarkdown(item.source, (await postTextOf(ports.files, itemId, item)) ?? "");

  if (target.kind === "comment" && text === null) return { kind: "no-comment" };

  if (!selectorHolds(projectText(text ?? ""), selector, selector.hint)) return { kind: "mismatch" };

  if (known !== undefined) {
    return storedAs("existing", { row: known, itemRevision: revisionOf(itemId, revised) });
  }

  const saved = await unlessChangedWhileHeld(
    db,
    shown,
    await saveHighlight(db, itemId, request, shown),
  );

  if (saved === null) return createHighlight(ports, itemId, request, shown);

  return "kind" in saved ? saved : storedAs("created", saved);
}
