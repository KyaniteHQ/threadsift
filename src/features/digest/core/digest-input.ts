import { eq, sql } from "drizzle-orm";

import { AI_INPUT_BYTES } from "../../../core/contract/ai-contract.ts";
import { hasDigestSource } from "../../../core/digest-state/digest-source.ts";
import {
  suppliedIdOf,
  suppliedOf,
  suppliedRead,
} from "../../../core/digest-state/supplied-digest.ts";
import type { JobOutcome } from "../../../core/jobs/job-outcome.ts";
import { hasOpenJob } from "../../../core/jobs/job-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { items, suppliedDigests } from "../../../core/schema/schema.ts";
import { guardedOutcome } from "../../ai/core/guarded-outcome.ts";
import { anchorReads, snapshotOf } from "../../item/core/highlight-publish.ts";
import { POST_TEXT_FILE } from "../../item/core/post-text.ts";
import { commentsStored } from "../../item/core/thread-selection.ts";
import type { ThreadAt } from "../../item/core/thread-selection.ts";

export function digestInput(db: Database, id: number) {
  return db
    .select({
      id: items.id,
      title: items.title,
      source: items.source,
      generation: items.generation,
      supplied: suppliedIdOf(),
      ...POST_TEXT_FILE,
      postText: sql<
        string | null
      >`iif(instr(${items.postText}, char(0)) > 0, ${items.postText}, substr(${items.postText}, 1, ${AI_INPUT_BYTES}))`,
      hasContent: sql<boolean>`${hasDigestSource()}`.mapWith(Boolean),
    })
    .from(items)
    .where(eq(items.id, id));
}

export type DigestInput = Awaited<ReturnType<typeof digestInput>>[number];

export async function readForPublishing(db: Database, itemId: number) {
  const [[item], supplied, ...reads] = await db.batch([
    digestInput(db, itemId),
    suppliedRead(db, itemId),
    ...anchorReads(db, itemId),
  ]);

  return { item, supplied: suppliedOf(supplied), anchors: snapshotOf(reads) };
}

export const DIGEST_INPUT = {
  key: items.id,
  version: items.generation,
  supplied: { key: suppliedDigests.itemId, value: suppliedDigests.id },
};

export function generationCurrent(
  item: Readonly<Pick<DigestInput, "id" | "generation" | "supplied">>,
) {
  return sql`exists (select 1 from ${items} where ${items.id} = ${item.id} and ${items.generation} = ${item.generation} and ${suppliedIdOf()} is ${item.supplied} and not ${hasOpenJob("fetch")})`;
}

export function promptCurrent({
  itemId,
  generation,
  submitted,
}: Readonly<ThreadAt & { submitted: ReadonlyArray<string> }>) {
  return sql`${generationCurrent({ id: itemId, generation, supplied: null })} and ${commentsStored({ itemId, generation }, submitted)}`;
}

export async function staleOutcome(
  db: Database,
  item: Readonly<DigestInput>,
): Promise<JobOutcome | null> {
  const outcome = guardedOutcome(db, generationCurrent(item));

  return (await outcome.currency.current()) ? null : outcome;
}
