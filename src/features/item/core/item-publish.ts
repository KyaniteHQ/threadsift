import { eq } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Database } from "../../../core/kernel/database.ts";
import { closeItemJobs } from "../../../core/kernel/job-close.ts";
import { NO_FILES } from "../../../core/kernel/job-outcome.ts";
import type {
  AnchoredOutcome,
  JobFiles,
  SettledOutcome,
} from "../../../core/kernel/job-outcome.ts";
import { items, media } from "../../../core/kernel/schema.ts";
import type { MediaRowValue } from "../../media/core/article-images.ts";
import type { Concluded } from "../../media/core/details.ts";
import { mediaWrites } from "../../media/core/media-writes.ts";
import type { StoredThread } from "../../thread/core/stored-thread.ts";
import { newestCaptureHolds } from "../../thread/core/thread-read.ts";
import { ownerOf, ownerOfItem, threadWrites } from "../../thread/core/thread-store.ts";
import { anchoredSequence, settledSequence } from "./publish-sequence.ts";
import type { ItemAt } from "./publish-sequence.ts";
import { fetchedRepository, repositoryWrites } from "./repositories.ts";
import { fetchedThread, settle, staleDigestCleared } from "./settle.ts";
import type { PendingDigest } from "./settle.ts";

export interface FetchedContent {
  readonly concluded: Concluded;
  readonly title: string | null;
  readonly columns: Readonly<{ postText: string | null; postTextKey: string | null }> | null;
  readonly images: ReadonlyArray<MediaRowValue>;
  readonly files: JobFiles;
  readonly suppliedDigest: string | null;
  readonly unchangedAt: number | null;
  readonly sameTextAt: number | null;
}

function archivedOf(concluded: Readonly<Concluded>) {
  return concluded.status === "ok" && concluded.found.content?.kind === "thread"
    ? concluded.found.content
    : null;
}

function fetchedRows(
  db: Database,
  itemId: number,
  concluded: Readonly<Concluded>,
  archived: ReturnType<typeof archivedOf>,
  images: ReadonlyArray<MediaRowValue>,
): ReadonlyArray<BatchItem<"sqlite">> {
  const repository = fetchedRepository(concluded);

  return [
    ...(repository === null ? [] : repositoryWrites(db, itemId, repository)),
    ...(archived === null
      ? []
      : threadWrites(db, ownerOfItem(itemId), archived.thread, archived.archivedAt, images)),
  ];
}

export function publishFetched(
  db: Database,
  job: Readonly<{ itemId: number; address: string }>,
  {
    concluded,
    title,
    columns,
    images,
    files,
    suppliedDigest,
    unchangedAt,
    sameTextAt,
  }: Readonly<FetchedContent>,
): Promise<SettledOutcome> | SettledOutcome {
  const { postText, ...settled } = settle(concluded, title, Date.now());
  const archived = archivedOf(concluded);
  const storesText = (postText !== undefined && postText !== null) || archived !== null;

  const at: ItemAt = {
    where: eq(items.id, job.itemId),
    owner: ownerOfItem(job.itemId),
    address: job.address,
  };

  return settledSequence(db, at, {
    fields: { ...settled, ...columns },
    postText,
    pendingDigest: storesText ? (suppliedDigest ?? items.pendingDigest) : null,
    unchangedAt,
    sameTextAt,
    nodes: archived?.thread.nodes,
    closing: [],
    beforeParts: [],
    afterParts: [
      ...fetchedRows(db, job.itemId, concluded, archived, images),
      ...(postText === undefined ? [] : mediaWrites(db, job.itemId, images)),
    ],
    files,
  });
}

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
  pendingDigest: PendingDigest,
): Promise<AnchoredOutcome> {
  const owner = ownerOf(place.normalizedUrl);

  const at: ItemAt = {
    where: eq(items.normalizedUrl, place.normalizedUrl),
    owner,
    address: place.address,
  };

  return anchoredSequence(db, at, {
    fields: { ...settle(fetchedThread(thread), null, Date.now()), postTextKey: null },
    postText: thread.postText,
    pendingDigest,
    unchangedAt: null,
    sameTextAt: await suppliedSameAt(db, place.normalizedUrl, thread),
    nodes: thread.nodes,
    closing: [
      staleDigestCleared(db, at.where, null),
      ...closeItemJobs(db, owner.id),
      db.delete(media).where(eq(media.itemId, owner.id)),
    ],
    beforeParts: threadWrites(db, owner, thread, null),
    afterParts: [],
    files: NO_FILES,
  });
}
