import { eq } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { items } from "../../../core/schema/schema.ts";
import { capturedFiles, copiesOf } from "../../../core/stored-files/item-file-objects.ts";
import { anchorReadsAt, snapshotOf } from "./highlight-anchoring.ts";
import type { AnchorSnapshot } from "./highlight-anchoring.ts";
import { mediaKeysOf } from "./media-writes.ts";
import { comparedReads } from "./text-compared.ts";
import type { ComparedRows } from "./text-compared.ts";

export interface ReplacedContent {
  readonly files: ReadonlyArray<string>;
  readonly text: ComparedRows;
  readonly anchors: AnchorSnapshot;
}

export async function replacedContent(db: Database, itemId: number): Promise<ReplacedContent> {
  const [copies, media, item, highlights, ...text] = await db.batch([
    copiesOf(db, itemId),
    mediaKeysOf(db, itemId),
    ...anchorReadsAt(db, eq(items.id, itemId)),
    ...comparedReads(db, itemId),
  ]);
  const [[stored]] = text;
  const keys = [{ key: stored?.postTextKey ?? null }, ...media];

  return {
    files: capturedFiles(
      keys.flatMap(({ key }) => (key === null ? [] : [key])),
      copies,
    ),
    text,
    anchors: snapshotOf([item, highlights]),
  };
}
