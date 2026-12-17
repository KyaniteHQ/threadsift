import { and, eq, notExists, or, sql } from "drizzle-orm";

import { markDigest } from "../../../core/kernel/digest-marker.ts";
import { openingDigest } from "../../../core/kernel/digest-opening.ts";
import {
  digestStillOwed,
  storedDigestRead,
  unreadableDigestAmong,
  unreadableDigestIn,
} from "../../../core/kernel/digest-stored.ts";
import { IS_FAILED, NOT_FAILED } from "../../../core/kernel/item-status.ts";
import { enqueueRows, hasOpenJob } from "../../../core/kernel/job-rows.ts";
import {
  LIBRARY_CHANGED,
  libraryRead,
  readShows,
  showsLibrary,
  unlessChangedWhileHeld,
} from "../../../core/kernel/library-identity.ts";
import type { LibraryChanged, ShownLibrary } from "../../../core/kernel/library-identity.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { heldBatch, whileOpen } from "../../../core/kernel/restore-hold.ts";
import type { Closed } from "../../../core/kernel/restore-hold.ts";
import { digests, items } from "../../../core/kernel/schema.ts";
import { LISTED_COLUMNS, itemRead, selectItems } from "../../item/core/item-selection.ts";
import type { ListedItemRow } from "../../item/core/item-selection.ts";

type DigestRetry =
  | { readonly kind: "answered"; readonly item: ListedItemRow }
  | LibraryChanged
  | Closed
  | undefined;

async function answered(ports: Ports, id: number, shown: ShownLibrary): Promise<DigestRetry> {
  const [identity, [item]] = await ports.db.batch([
    libraryRead(ports.db),
    itemRead(ports.db, eq(items.id, id)),
  ] as const);

  if (!readShows(shown, identity)) return LIBRARY_CHANGED;

  return item === undefined ? undefined : { kind: "answered", item };
}

function unreadableDigest(id: number, rows: ReadonlyArray<Readonly<{ digest: string }>>) {
  const stored = unreadableDigestAmong(rows);

  return stored === null
    ? sql`0`
    : sql`exists (select 1 from ${digests} where ${digests.itemId} = ${id} and ${digests.digest} = ${stored})`;
}

function withoutCorrupt(stored: string | null) {
  return sql`case when ${items.pendingDigest} is ${unreadableDigestIn(stored)} then null else ${items.pendingDigest} end`;
}

function retryReads(ports: Ports, id: number) {
  return ports.db.batch([
    libraryRead(ports.db),
    ports.db
      .select({
        originalUrl: items.originalUrl,
        normalizedUrl: items.normalizedUrl,
        pendingDigest: items.pendingDigest,
        failed: sql<boolean>`${IS_FAILED}`.mapWith(Boolean),
      })
      .from(items)
      .where(eq(items.id, id)),
    storedDigestRead(ports.db, id),
  ] as const);
}

async function queuedDigest(ports: Ports, id: number, shown: ShownLibrary): Promise<DigestRetry> {
  const [identity, [known], stored] = await retryReads(ports, id);

  if (!readShows(shown, identity)) return LIBRARY_CHANGED;

  if (known === undefined) return undefined;

  if (known.failed) return answered(ports, id, shown);

  const live =
    and(eq(items.id, id), NOT_FAILED, or(digestStillOwed(), unreadableDigest(id, stored))) ??
    sql`0`;

  const written = await heldBatch(
    ports.db,
    [
      ports.db
        .update(items)
        .set({ pendingDigest: withoutCorrupt(known.pendingDigest) })
        .where(and(live, notExists(hasOpenJob("digest")))),
      openingDigest(ports.db, {
        scope: live,
        address: known.originalUrl,
        now: Date.now(),
      }),
      markDigest(ports.db, id, null),
      selectItems(ports.db, LISTED_COLUMNS).where(eq(items.normalizedUrl, known.normalizedUrl)),
    ] as const,
    sql`${showsLibrary(shown)} and exists (select 1 from ${items} where ${live})`,
  );

  if (written === null) return answered(ports, id, shown);

  const [, queued, , [item]] = written;

  await enqueueRows(ports, queued);

  return item === undefined ? undefined : { kind: "answered", item };
}

export async function retryDigest(
  ports: Ports,
  id: number,
  shown: ShownLibrary,
): Promise<DigestRetry> {
  const retried = await whileOpen(() => queuedDigest(ports, id, shown));

  return unlessChangedWhileHeld(ports.db, shown, retried);
}
