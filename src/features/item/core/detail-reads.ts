import { eq } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { resolvedFile } from "../../../core/kernel/item-file-objects.ts";
import { githubRepos, items } from "../../../core/kernel/schema.ts";
import { sizedImageRows } from "../../media/core/media-reads.ts";
import { X_READER_COLUMNS, threadReads } from "../../thread/core/thread-read.ts";
import { digestRows, openRelatedPick, relatedRows, tagRows } from "./digest-reads.ts";
import { highlightRows } from "./highlights.ts";
import { DETAIL_COLUMNS, selectItems } from "./item-selection.ts";
import { noteRows } from "./notes.ts";
import { REPOSITORY_COLUMNS } from "./repositories.ts";

function readerItem(db: Database, id: number) {
  return selectItems(db, {
    ...DETAIL_COLUMNS,
    ...X_READER_COLUMNS,
    postRevision: items.generation,
    textLocation: resolvedFile(items.postTextKey).as("text_location"),
  }).where(eq(items.id, id));
}

export function detailReads(db: Database, id: number) {
  return db.batch([
    readerItem(db, id),
    digestRows(db, id),
    tagRows(db, id),
    db.select(REPOSITORY_COLUMNS).from(githubRepos).where(eq(githubRepos.itemId, id)),
    ...threadReads(db, id),
    highlightRows(db, id),
    noteRows(db, id),
    sizedImageRows(db, id),
    relatedRows(db, id),
    openRelatedPick(db, id),
  ] as const);
}
