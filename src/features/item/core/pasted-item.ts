import { and, eq, notExists, sql } from "drizzle-orm";

import type { SuppliedDigest } from "../../../core/contract/digest-schema.ts";
import type { Link } from "../../../core/contract/links.ts";
import { pageCaptured } from "../../../core/kernel/captured-page.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { closeItemJobs } from "../../../core/kernel/job-close.ts";
import { hasOpenJob, openingItemJob } from "../../../core/kernel/job-rows.ts";
import { itemRevisions, items } from "../../../core/kernel/schema.ts";
import {
  suppliedChangeOf,
  suppliedChanged,
  suppliedDropped,
} from "../../../core/kernel/supplied-digest.ts";
import { STALE } from "../../../core/kernel/vault-stale.ts";
import type { Concluded } from "../../media/core/details.ts";
import { ownerOf } from "../../thread/core/thread-store.ts";
import { itemInsert } from "./item-insert.ts";
import { itemRead } from "./item-selection.ts";
import { revisionRaised } from "./revision-write.ts";
import { reopenedFetch, settle, staleDigestCleared } from "./settle.ts";
import type { Settled } from "./settle.ts";

type FailedFetch = Exclude<Concluded, { status: "ok" }>;

interface Pasted {
  readonly originalUrl: string;
  readonly address: string;
  readonly digest: Readonly<SuppliedDigest> | undefined;
  readonly addedByToken: number | null;
}

export function queuedItem(
  db: Database,
  { originalUrl, address, digest, addedByToken }: Readonly<Pasted>,
  link: Readonly<Link>,
) {
  const now = Date.now();
  const itemKey = eq(items.normalizedUrl, link.normalizedUrl);
  const opening = openingItemJob(db, { kind: "fetch", address, now, where: itemKey });
  const read = itemRead(db, itemKey);

  return {
    insert: itemInsert(db, { link, originalUrl, savedAt: now, addedByToken }),
    opening,
    read,
    rest: [
      reopenedFetch(db, itemKey),
      opening,
      read,
      ...STALE.itemChanged(db, itemKey),
      ...suppliedChanged(db, itemKey, suppliedChangeOf(digest)),
    ] as const,
  };
}

export function queuedPage(
  db: Database,
  pasted: Readonly<Pasted>,
  link: Readonly<Link>,
  page: string,
) {
  const { normalizedUrl } = link;
  const { address } = pasted;
  const { insert, rest } = queuedItem(db, pasted, link);

  return {
    insert,
    rest: [
      staleDigestCleared(db, eq(items.normalizedUrl, normalizedUrl), page),
      ...closeItemJobs(db, ownerOf(normalizedUrl).id),
      ...rest,
      pageCaptured(db, { normalizedUrl, address, page }),
    ] as const,
  };
}

function settledWhileIdle(db: Database, itemId: number, settled: Readonly<Settled>) {
  return [
    suppliedDropped(db, and(eq(items.id, itemId), notExists(hasOpenJob("digest"))) ?? sql`0`),
    db
      .update(items)
      .set(settled)
      .where(and(eq(items.id, itemId), notExists(hasOpenJob()))),
  ] as const;
}

export function failedNewItem(
  db: Database,
  {
    link,
    address,
    addedByToken,
    fetched,
    now,
  }: Readonly<{
    link: Readonly<Link>;
    address: string;
    addedByToken: number | null;
    fetched: Readonly<FailedFetch>;
    now: number;
  }>,
) {
  const itemKey = eq(items.normalizedUrl, link.normalizedUrl);

  const read = itemRead(db, itemKey);
  const { guarded } = itemInsert(db, {
    link,
    originalUrl: address,
    savedAt: now,
    addedByToken,
    fetched: settle(fetched, now, "new"),
  });

  return { writes: [...guarded, read, ...STALE.itemChanged(db, itemKey)] as const, read };
}

export function failedItemAgain(
  db: Database,
  itemId: number,
  fetched: Readonly<FailedFetch>,
  now: number,
) {
  const read = itemRead(db, eq(items.id, itemId));

  return {
    writes: [
      ...settledWhileIdle(db, itemId, settle(fetched, now)),
      revisionRaised(db, eq(itemRevisions.itemId, itemId)),
      read,
    ] as const,
    read,
  };
}
