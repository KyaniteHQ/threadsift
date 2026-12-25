import { eq } from "drizzle-orm";

import type { Link } from "../../../core/contract/links.ts";
import { settledInOrder } from "../../../core/kernel/in-order.ts";
import { closeItemJobs } from "../../../core/kernel/job-close.ts";
import { NO_FILES } from "../../../core/kernel/job-outcome.ts";
import type { AnchoredOutcome } from "../../../core/kernel/job-outcome.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { items } from "../../../core/kernel/schema.ts";
import type { SuppliedChange } from "../../../core/kernel/supplied-digest.ts";
import { itemMediaDropped } from "../../media/core/media-removal.ts";
import type { StoredThread } from "../../thread/core/stored-thread.ts";
import { ownerOf, threadWrites } from "../../thread/core/thread-store.ts";
import { anchorSnapshot } from "./highlight-publish.ts";
import { itemInsert } from "./item-insert.ts";
import { storedSequence } from "./publish-sequence.ts";
import type { ItemAt } from "./publish-sequence.ts";
import { fetchedThread, settle, staleDigestCleared } from "./settle.ts";
import { NOT_STORED, compared } from "./text-compared.ts";
import type { Compared } from "./text-compared.ts";

interface SuppliedPlace extends Link {
  readonly address: string;
  readonly addedByToken: number | null;
}

async function storedCompared(
  ports: Readonly<Pick<Ports, "db" | "files">>,
  normalizedUrl: string,
  thread: Readonly<StoredThread>,
): Promise<Compared> {
  const [stored] = await ports.db
    .select({ id: items.id })
    .from(items)
    .where(eq(items.normalizedUrl, normalizedUrl));

  return stored === undefined
    ? NOT_STORED
    : compared(ports, stored.id, { postText: thread.postText, thread, description: null });
}

async function suppliedOutcome(
  ports: Readonly<Pick<Ports, "db" | "files">>,
  place: Readonly<SuppliedPlace>,
  thread: Readonly<StoredThread>,
  supplied: Readonly<SuppliedChange>,
): Promise<AnchoredOutcome> {
  const { db } = ports;
  const owner = ownerOf(place.normalizedUrl);

  const at: ItemAt = {
    where: eq(items.normalizedUrl, place.normalizedUrl),
    owner,
  };

  const [read, snapshot] = await settledInOrder([
    storedCompared(ports, place.normalizedUrl, thread),
    anchorSnapshot(db, at.where),
  ]);

  return storedSequence(
    db,
    at,
    {
      fields: { ...settle(fetchedThread(thread), Date.now()), postTextKey: null },
      postText: thread.postText,
      supplied,
      compared: read,
      digestsAgain: true,
      nodes: thread.nodes,
      closing: [
        staleDigestCleared(db, at.where, null),
        ...closeItemJobs(db, owner.id),
        itemMediaDropped(db, owner.id),
      ],
      beforeParts: threadWrites(db, owner, thread),
      afterParts: [],
      files: NO_FILES,
    },
    () => suppliedOutcome(ports, place, thread, supplied),
    snapshot,
  );
}

export async function publishSupplied(
  ports: Readonly<Pick<Ports, "db" | "files">>,
  place: Readonly<SuppliedPlace>,
  thread: Readonly<StoredThread>,
  supplied: Readonly<SuppliedChange>,
) {
  return {
    insert: itemInsert(ports.db, {
      link: place,
      originalUrl: place.address,
      savedAt: Date.now(),
      addedByToken: place.addedByToken,
    }),
    outcome: await suppliedOutcome(ports, place, thread, supplied),
  };
}
