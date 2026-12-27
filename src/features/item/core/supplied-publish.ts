import { eq } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import type { Link } from "../../../core/contract/links.ts";
import type { SuppliedChange } from "../../../core/digest-state/supplied-digest.ts";
import { NO_FILES } from "../../../core/jobs/job-outcome.ts";
import type { AnchoredOutcome } from "../../../core/jobs/job-outcome.ts";
import { guardHolds } from "../../../core/kernel/guards.ts";
import { settledInOrder } from "../../../core/kernel/in-order.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { onlyWhen } from "../../../core/kernel/sql-expressions.ts";
import { commit, sequence, written } from "../../../core/library-hold/change.ts";
import { items } from "../../../core/schema/schema.ts";
import type { StoredThread } from "../../source/core/stored-thread.ts";
import { anchorSnapshot } from "./highlight-anchoring.ts";
import { itemInsert } from "./item-insert.ts";
import { readingStopped } from "./item-reading.ts";
import { itemMediaDropped } from "./media-removal.ts";
import { storedSequence } from "./publish-sequence.ts";
import type { ItemAt } from "./publish-sequence.ts";
import { fetchedThread, settle, staleDigestCleared } from "./settle.ts";
import { NOT_STORED, compared } from "./text-compared.ts";
import type { Compared } from "./text-compared.ts";
import { ownerOf, threadWrites } from "./thread-store.ts";

export interface SuppliedPlace extends Link {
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
        ...readingStopped(db, owner.id),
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

export type SuppliedThread =
  | { readonly kind: "published"; readonly created: boolean }
  | { readonly kind: "refused" };

export async function threadSupplied(
  ports: Readonly<Pick<Ports, "db" | "files">>,
  place: Readonly<SuppliedPlace>,
  thread: Readonly<StoredThread>,
  {
    supplied,
    requires,
  }: Readonly<{ supplied: SuppliedChange; requires: Readonly<SQLWrapper> | undefined }>,
): Promise<SuppliedThread> {
  const { db } = ports;
  const insert = itemInsert(db, {
    link: place,
    originalUrl: place.address,
    savedAt: Date.now(),
    addedByToken: place.addedByToken,
  });

  const published = async ({
    writes,
    precondition,
  }: Readonly<AnchoredOutcome>): Promise<SuppliedThread> => {
    const holds =
      requires === undefined ? precondition.holds : onlyWhen(precondition.holds, requires);
    const saved = await commit(
      db,
      { thread: sequence({ created: insert, published: written(writes) }) },
      holds,
    );

    if (saved !== null) return { kind: "published", created: saved.thread.created };

    if (requires !== undefined && !(await guardHolds(db, requires))) return { kind: "refused" };

    return published(await precondition.rebuild());
  };

  return published(await suppliedOutcome(ports, place, thread, supplied));
}
