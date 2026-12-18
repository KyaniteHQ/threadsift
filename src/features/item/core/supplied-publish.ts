import { eq } from "drizzle-orm";

import { settledInOrder } from "../../../core/kernel/in-order.ts";
import { closeItemJobs } from "../../../core/kernel/job-close.ts";
import { NO_FILES } from "../../../core/kernel/job-outcome.ts";
import type { AnchoredOutcome } from "../../../core/kernel/job-outcome.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { items, media } from "../../../core/kernel/schema.ts";
import type { SuppliedChange } from "../../../core/kernel/supplied-digest.ts";
import type { StoredThread } from "../../thread/core/stored-thread.ts";
import { ownerOf, threadWrites } from "../../thread/core/thread-store.ts";
import { anchorSnapshot } from "./highlight-publish.ts";
import { anchoredSequence } from "./publish-sequence.ts";
import type { ItemAt } from "./publish-sequence.ts";
import { fetchedThread, settle, staleDigestCleared } from "./settle.ts";
import { compared } from "./text-compared.ts";

async function storedSameAs(
  ports: Readonly<Pick<Ports, "db" | "files">>,
  normalizedUrl: string,
  thread: Readonly<StoredThread>,
): Promise<number | null> {
  const [stored] = await ports.db
    .select({ id: items.id })
    .from(items)
    .where(eq(items.normalizedUrl, normalizedUrl));

  if (stored === undefined) return null;

  const { sameTextAt } = await compared(ports, stored.id, {
    postText: thread.postText,
    thread,
    description: null,
  });

  return sameTextAt;
}

export async function publishSupplied(
  ports: Readonly<Pick<Ports, "db" | "files">>,
  place: Readonly<{ normalizedUrl: string }>,
  thread: Readonly<StoredThread>,
  supplied: Readonly<SuppliedChange>,
): Promise<AnchoredOutcome> {
  const { db } = ports;
  const owner = ownerOf(place.normalizedUrl);

  const at: ItemAt = {
    where: eq(items.normalizedUrl, place.normalizedUrl),
    owner,
  };

  const [sameTextAt, snapshot] = await settledInOrder([
    storedSameAs(ports, place.normalizedUrl, thread),
    anchorSnapshot(db, at.where),
  ]);

  return anchoredSequence(
    db,
    at,
    {
      fields: { ...settle(fetchedThread(thread), null, Date.now()), postTextKey: null },
      postText: thread.postText,
      supplied,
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
