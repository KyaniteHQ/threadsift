import { eq } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { settledInOrder } from "../../../core/kernel/in-order.ts";
import { closeItemJobs } from "../../../core/kernel/job-close.ts";
import { NO_FILES } from "../../../core/kernel/job-outcome.ts";
import type { AnchoredOutcome } from "../../../core/kernel/job-outcome.ts";
import { items, media } from "../../../core/kernel/schema.ts";
import type { StoredThread } from "../../thread/core/stored-thread.ts";
import { newestCaptureHolds } from "../../thread/core/thread-read.ts";
import { ownerOf, threadWrites } from "../../thread/core/thread-store.ts";
import { anchorSnapshot } from "./highlight-publish.ts";
import { anchoredSequence } from "./publish-sequence.ts";
import type { ItemAt } from "./publish-sequence.ts";
import { fetchedThread, settle, staleDigestCleared } from "./settle.ts";
import type { PendingDigest } from "./settle.ts";

async function suppliedSameAt(
  db: Database,
  normalizedUrl: string,
  thread: Readonly<StoredThread>,
): Promise<number | null> {
  const [stored] = await db
    .select({
      id: items.id,
      generation: items.generation,
      postText: items.postText,
      postTextKey: items.postTextKey,
    })
    .from(items)
    .where(eq(items.normalizedUrl, normalizedUrl));

  if (stored === undefined || stored.postTextKey !== null) return null;

  const same = await newestCaptureHolds(db, stored.id, thread);

  return same && stored.postText === thread.postText ? stored.generation : null;
}

export async function publishSupplied(
  db: Database,
  place: Readonly<{ normalizedUrl: string; address: string }>,
  thread: Readonly<StoredThread>,
  pendingDigest: PendingDigest | Readonly<PromiseLike<PendingDigest>>,
): Promise<AnchoredOutcome> {
  const owner = ownerOf(place.normalizedUrl);

  const at: ItemAt = {
    where: eq(items.normalizedUrl, place.normalizedUrl),
    owner,
    address: place.address,
  };

  const [pending, sameTextAt, snapshot] = await settledInOrder([
    pendingDigest,
    suppliedSameAt(db, place.normalizedUrl, thread),
    anchorSnapshot(db, at.where),
  ]);

  return anchoredSequence(
    db,
    at,
    {
      fields: { ...settle(fetchedThread(thread), null, Date.now()), postTextKey: null },
      postText: thread.postText,
      pendingDigest: pending,
      unchangedAt: null,
      sameTextAt,
      nodes: thread.nodes,
      closing: [
        staleDigestCleared(db, at.where, null),
        ...closeItemJobs(db, owner.id),
        db.delete(media).where(eq(media.itemId, owner.id)),
      ],
      beforeParts: threadWrites(db, owner, thread, null),
      afterParts: [],
      files: NO_FILES,
    },
    snapshot,
  );
}
