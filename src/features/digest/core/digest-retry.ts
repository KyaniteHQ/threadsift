import { and, eq, sql } from "drizzle-orm";

import { markDigest } from "../../../core/digest-state/digest-marker.ts";
import { openingDigest } from "../../../core/digest-state/digest-opening.ts";
import { digestStillOwed } from "../../../core/digest-state/digest-stored.ts";
import { IS_FAILED, NOT_FAILED } from "../../../core/jobs/item-status.ts";
import { enqueueRows } from "../../../core/jobs/job-rows.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import {
  LIBRARY_CHANGED,
  libraryRead,
  readShows,
  showsLibrary,
  unlessChangedWhileHeld,
} from "../../../core/library-hold/library-identity.ts";
import type { LibraryChanged, ShownLibrary } from "../../../core/library-hold/library-identity.ts";
import { heldBatch, whileOpen } from "../../../core/library-hold/restore-hold.ts";
import type { Closed } from "../../../core/library-hold/restore-hold.ts";
import { items } from "../../../core/schema/schema.ts";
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

function retryReads(ports: Ports, id: number) {
  return ports.db.batch([
    libraryRead(ports.db),
    ports.db
      .select({
        originalUrl: items.originalUrl,
        normalizedUrl: items.normalizedUrl,
        failed: sql<boolean>`${IS_FAILED}`.mapWith(Boolean),
      })
      .from(items)
      .where(eq(items.id, id)),
  ] as const);
}

async function queuedDigest(ports: Ports, id: number, shown: ShownLibrary): Promise<DigestRetry> {
  const [identity, [known]] = await retryReads(ports, id);

  if (!readShows(shown, identity)) return LIBRARY_CHANGED;

  if (known === undefined) return undefined;

  if (known.failed) return answered(ports, id, shown);

  const live = and(eq(items.id, id), NOT_FAILED, digestStillOwed()) ?? sql`0`;

  const written = await heldBatch(
    ports.db,
    [
      openingDigest(ports.db, {
        scope: live,
        now: Date.now(),
      }),
      markDigest(ports.db, id, null),
      selectItems(ports.db, LISTED_COLUMNS).where(eq(items.normalizedUrl, known.normalizedUrl)),
    ] as const,
    sql`${showsLibrary(shown)} and exists (select 1 from ${items} where ${live})`,
  );

  if (written === null) return answered(ports, id, shown);

  const [queued, , [item]] = written;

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
