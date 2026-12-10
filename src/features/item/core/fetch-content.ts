import { and, asc, desc, eq, sql } from "drizzle-orm";

import { withoutImageAttempts } from "../../../core/contract/file-keys.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { isReadableDigest, readStoredDigest } from "../../../core/kernel/digest-stored.ts";
import type { ClaimedJob, JobPorts } from "../../../core/kernel/job-outcome.ts";
import { digests, items, threadComments, threads } from "../../../core/kernel/schema.ts";
import type { Concluded } from "../../media/core/details.ts";
import { mediaKeysOf } from "../../media/core/media-writes.ts";
import { storeMedia } from "../../media/core/store-media.ts";
import { placePostText } from "../../thread/core/post-text-files.ts";
import { postTextOf as storedTextOf } from "../../thread/core/post-text.ts";
import type { StoredThread } from "../../thread/core/stored-thread.ts";
import { type FetchedContent, publishFetched } from "./item-publish.ts";
import { fetchedThread, isRetryable, postTextOf } from "./settle.ts";

type Fresh = Readonly<{
  postText: string | null;
  thread: Readonly<Pick<StoredThread, "nodes" | "linkedUrl">> | null;
}>;

async function storedPostText(ports: JobPorts, itemId: number): Promise<string | null> {
  const [item] = await ports.db
    .select({ postText: items.postText, postTextKey: items.postTextKey })
    .from(items)
    .where(eq(items.id, itemId));

  return item === undefined ? null : storedTextOf(ports.files, itemId, item);
}

async function storedThread(db: Database, itemId: number) {
  const newest = sql`(select max(${threadComments.generation}) from ${threadComments} where ${threadComments.itemId} = ${itemId})`;

  const [nodes, [header]] = await db.batch([
    db
      .select({
        id: threadComments.id,
        parentId: threadComments.parentId,
        kind: threadComments.kind,
        body: threadComments.body,
        eligible: threadComments.eligible,
      })
      .from(threadComments)
      .where(and(eq(threadComments.itemId, itemId), sql`${threadComments.generation} = ${newest}`))
      .orderBy(asc(threadComments.position)),
    db
      .select({ linkedUrl: threads.linkedUrl })
      .from(threads)
      .where(eq(threads.itemId, itemId))
      .orderBy(desc(threads.generation))
      .limit(1),
  ]);

  return { nodes, linkedUrl: header?.linkedUrl ?? null };
}

function stableText(text: string | null): string | null {
  return text === null ? null : withoutImageAttempts(text);
}

async function digestReadsOrIsAbsent(db: Database, itemId: number): Promise<boolean> {
  const [stored] = await db
    .select({ digest: digests.digest })
    .from(digests)
    .where(eq(digests.itemId, itemId));

  return stored === undefined || isReadableDigest(readStoredDigest(stored.digest));
}

async function holdsFetched(ports: JobPorts, itemId: number, fresh: Fresh): Promise<boolean> {
  const [storedText, stored, digestReads] = await Promise.all([
    storedPostText(ports, itemId),
    storedThread(ports.db, itemId),
    digestReadsOrIsAbsent(ports.db, itemId),
  ]);

  if (!digestReads || stableText(storedText) !== stableText(fresh.postText)) return false;

  const nodes = fresh.thread?.nodes ?? [];

  return (
    stored.linkedUrl === (fresh.thread?.linkedUrl ?? null) &&
    stored.nodes.length === nodes.length &&
    stored.nodes.every((node, at) => {
      const next = nodes[at];

      return (
        next !== undefined &&
        node.id === next.id &&
        node.parentId === next.parentId &&
        node.kind === next.kind &&
        node.body === next.body &&
        node.eligible === next.eligible
      );
    })
  );
}

async function settledContent(
  ports: JobPorts,
  job: Readonly<ClaimedJob>,
  fetched: Readonly<Concluded>,
  title: string | null,
  deadline: AbortSignal,
  suppliedDigest: string | null,
): Promise<FetchedContent> {
  const stored = await storeMedia(ports, job, fetched, deadline);
  const postText = postTextOf(stored.fetched);
  const content = stored.fetched.status === "ok" ? stored.fetched.found.content : null;

  const [placed, replacedMedia, unchanged] = await Promise.all([
    placePostText(ports, job, postText),
    postText === undefined ? [] : mediaKeysOf(ports.db, job.itemId),
    postText === undefined
      ? false
      : holdsFetched(ports, job.itemId, {
          postText,
          thread: content?.kind === "thread" ? content.thread : null,
        }),
  ]);

  return {
    concluded: stored.fetched,
    title,
    columns: placed.columns,
    images: stored.rows,
    files: {
      written: [...placed.files.written, ...stored.written],
      superseded: [...placed.files.superseded, ...replacedMedia],
    },
    suppliedDigest,
    unchanged,
  };
}

async function titleOf(db: Database, itemId: number): Promise<string | null> {
  const [item] = await db.select({ title: items.title }).from(items).where(eq(items.id, itemId));

  return item?.title ?? null;
}

export async function settledFetch(
  ports: JobPorts,
  job: Readonly<ClaimedJob>,
  fetched: Readonly<Concluded>,
  deadline: AbortSignal,
  suppliedDigest: string | null,
) {
  const title = isRetryable(fetched.status) ? await titleOf(ports.db, job.itemId) : null;

  return publishFetched(
    ports.db,
    job,
    await settledContent(ports, job, fetched, title, deadline, suppliedDigest),
  );
}

export function settledThread(
  ports: JobPorts,
  job: Readonly<ClaimedJob>,
  thread: Readonly<StoredThread>,
  deadline: AbortSignal,
  suppliedDigest: string | null,
) {
  return settledFetch(ports, job, fetchedThread(thread), deadline, suppliedDigest);
}
