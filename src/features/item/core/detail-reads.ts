import { eq } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { libraryRead } from "../../../core/library-hold/library-identity.ts";
import { githubRepos, items } from "../../../core/schema/schema.ts";
import { resolvedFile } from "../../../core/stored-files/item-file-objects.ts";
import { digestRows, openRelatedPick, relatedRows, tagRows } from "./digest-reads.ts";
import { highlightRows } from "./highlights.ts";
import { DETAIL_COLUMNS, selectItems } from "./item-selection.ts";
import { picturesMissing, sizedImageRows } from "./media-reads.ts";
import { noteRows } from "./notes.ts";
import { REPOSITORY_COLUMNS } from "./repositories.ts";
import { threadView } from "./thread-read.ts";

function readerItem(db: Database, id: number) {
  return selectItems(db, {
    ...DETAIL_COLUMNS,
    ...threadView.columns,
    picturesMissing: picturesMissing(),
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
    ...threadView.reads(db, id),
    highlightRows(db, id),
    noteRows(db, id),
    sizedImageRows(db, id),
    relatedRows(db, id),
    openRelatedPick(db, id),
    libraryRead(db),
  ] as const);
}
