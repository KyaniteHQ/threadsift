import { and, eq, notExists, sql } from "drizzle-orm";

import type { SuppliedDigest } from "../../../core/contract/digest-schema.ts";
import type { Link } from "../../../core/contract/links.ts";
import {
  suppliedChangeOf,
  suppliedChanged,
  suppliedDropped,
} from "../../../core/digest-state/supplied-digest.ts";
import { hasOpenJob, openingItemJob } from "../../../core/jobs/job-rows.ts";
import type { OpenedJobs } from "../../../core/jobs/job-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { eachOf, sequence, written } from "../../../core/library-hold/change.ts";
import type { Change } from "../../../core/library-hold/change.ts";
import { itemRevisions, items } from "../../../core/schema/schema.ts";
import { STALE } from "../../../core/vault-queue/vault-stale.ts";
import { groupWithinBudget } from "../../access/core/agent-token-budget.ts";
import type { Concluded } from "../../source/core/details.ts";
import { pageCaptured } from "./captured-page.ts";
import { itemInsert } from "./item-insert.ts";
import { readingStopped } from "./item-reading.ts";
import { itemRead } from "./item-selection.ts";
import type { ListedItemRow } from "./item-selection.ts";
import { revisionRaised } from "./revision-raised.ts";
import { reopenedFetch, settle, staleDigestCleared } from "./settle.ts";
import type { Settled } from "./settle.ts";
import { ownerOf } from "./thread-store.ts";

type FailedFetch = Exclude<Concluded, { status: "ok" }>;

interface Pasted {
  readonly originalUrl: string;
  readonly address: string;
  readonly digest: Readonly<SuppliedDigest> | undefined;
  readonly addedByToken: number | null;
}

interface Queued {
  readonly item: ListedItemRow | undefined;
  readonly opened: OpenedJobs;
}

export function queuedItem(db: Database, pasted: Readonly<Pasted>, link: Readonly<Link>) {
  return sequence(queuedSteps(db, pasted, link));
}

export function queuedGroup(
  db: Database,
  addedByToken: number | null,
  group: ReadonlyArray<Readonly<{ paste: Omit<Pasted, "addedByToken">; link: Link }>>,
) {
  const savedAt = Date.now();

  return groupWithinBudget(
    db,
    { addedByToken, savedAt },
    eachOf(
      group.map(({ paste, link }) =>
        sequence(queuedSteps(db, { ...paste, addedByToken }, link, savedAt)),
      ),
    ),
  );
}

function queuedSteps(
  db: Database,
  { originalUrl, address, digest, addedByToken }: Readonly<Pasted>,
  link: Readonly<Link>,
  groupSavedAt?: number,
) {
  const now = groupSavedAt ?? Date.now();
  const itemKey = eq(items.normalizedUrl, link.normalizedUrl);
  const opening = openingItemJob(db, { kind: "fetch", address, now, where: itemKey });
  const read = itemRead(db, { normalizedUrl: link.normalizedUrl });

  const queued: Change<Queued> = {
    before: [],
    writes: [
      reopenedFetch(db, itemKey),
      opening,
      read,
      ...STALE.itemChanged(db, itemKey),
      ...suppliedChanged(db, itemKey, suppliedChangeOf(digest)),
    ],
    read: (resultOf) => ({ item: resultOf(read)[0], opened: resultOf(opening) }),
  };

  return {
    created: itemInsert(db, {
      link,
      originalUrl,
      savedAt: now,
      addedByToken,
      inGroup: groupSavedAt !== undefined,
    }),
    queued,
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
  const { created, queued } = queuedSteps(db, pasted, link);

  return sequence({
    created,
    closed: written([
      staleDigestCleared(db, eq(items.normalizedUrl, normalizedUrl), page),
      ...readingStopped(db, ownerOf(normalizedUrl).id),
    ]),
    queued,
    captured: written([pageCaptured(db, { normalizedUrl, address, page })]),
  });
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
): Change<ListedItemRow | undefined> {
  const itemKey = eq(items.normalizedUrl, link.normalizedUrl);

  const read = itemRead(db, { normalizedUrl: link.normalizedUrl });
  const insert = itemInsert(db, {
    link,
    originalUrl: address,
    savedAt: now,
    addedByToken,
    fetched: settle(fetched, now, "new"),
  });

  return {
    before: [],
    writes: [...insert.writes, read, ...STALE.itemChanged(db, itemKey)],
    read: (resultOf) => resultOf(read)[0],
  };
}

export function failedItemAgain(
  db: Database,
  itemId: number,
  fetched: Readonly<FailedFetch>,
  now: number,
): Change<ListedItemRow | undefined> {
  const read = itemRead(db, { id: itemId });

  return {
    before: [],
    writes: [
      ...settledWhileIdle(db, itemId, settle(fetched, now)),
      revisionRaised(db, eq(itemRevisions.itemId, itemId)),
      read,
    ],
    read: (resultOf) => resultOf(read)[0],
  };
}
