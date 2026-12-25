import { asc, eq } from "drizzle-orm";

import { selectorHolds } from "../../../core/contract/highlight-anchor.ts";
import type {
  CreateHighlightRequest,
  Highlight,
  HighlightTarget,
  HighlightsView,
} from "../../../core/contract/highlight-contract.ts";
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
import { POST_TEXT_FILE, postTextOf } from "../../thread/core/post-text.ts";
import { readGeneration } from "../../thread/core/thread-generation.ts";
import { readableBody } from "../../thread/core/thread-read.ts";
import { existingHighlight, saveHighlight } from "./highlight-save.ts";
import type { SavedHighlight } from "./highlight-save.ts";
import { revisionOf, revisionRead } from "./item-revision-read.ts";

type CreatedHighlight =
  | {
      readonly kind: "created" | "existing";
      readonly highlight: Highlight;
      readonly itemRevision: number;
    }
  | { readonly kind: "no-item" | "no-comment" | "stale" | "mismatch" }
  | LibraryChanged
  | Closed;

type Revisions = Readonly<{ post: number; comments: number | null }>;

function targetOf(row: Readonly<HighlightRow>): HighlightTarget {
  return row.commentId === null ? { kind: "post" } : { kind: "comment", commentId: row.commentId };
}

function highlightOf(row: Readonly<HighlightRow>, revisions: Revisions): Highlight {
  const revision = row.commentId === null ? revisions.post : revisions.comments;

  const recorded = {
    id: row.id,
    target: targetOf(row),
    selector: { exact: row.exact, prefix: row.prefix, suffix: row.suffix, hint: row.hint },
    createdAt: row.createdAt,
  };

  if (row.status !== "attached") {
    return { ...recorded, status: "unattached", reason: row.status, revision };
  }

  if (row.start === null || revision === null) {
    throw new Error(`Highlight ${String(row.id)} is attached and has no place`);
  }

  return { ...recorded, status: "attached", revision, start: row.start };
}

export function highlightRows(db: Database, itemId: number) {
  return db
    .select()
    .from(highlights)
    .where(eq(highlights.itemId, itemId))
    .orderBy(asc(highlights.id));
}

export function highlightsViewOf(
  rows: ReadonlyArray<HighlightRow>,
  revisions: Revisions,
): HighlightsView {
  return { revisions, items: rows.map((row) => highlightOf(row, revisions)) };
}

function storedAs(
  kind: "created" | "existing",
  { row, itemRevision }: SavedHighlight,
  revisions: Revisions,
): CreatedHighlight {
  return { kind, highlight: highlightOf(row, revisions), itemRevision };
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
      : await postTextOf(ports.files, itemId, item);

  if (target.kind === "comment" && text === null) return { kind: "no-comment" };

  if (!selectorHolds(projectText(text ?? ""), selector, selector.hint)) return { kind: "mismatch" };

  const revisions = { post: item.generation, comments: item.comments };

  if (known !== undefined) {
    return storedAs(
      "existing",
      { row: known, itemRevision: revisionOf(itemId, revised) },
      revisions,
    );
  }

  const saved = await unlessChangedWhileHeld(
    db,
    shown,
    await saveHighlight(db, itemId, request, shown),
  );

  if (saved === null) return createHighlight(ports, itemId, request, shown);

  return "kind" in saved ? saved : storedAs("created", saved, revisions);
}
