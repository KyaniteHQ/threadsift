import { eq } from "drizzle-orm";

import { withoutImageAttempts } from "../../../core/contract/file-keys.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { ClaimedJob, JobPorts } from "../../../core/kernel/job-outcome.ts";
import { items } from "../../../core/kernel/schema.ts";
import type { Concluded } from "../../media/core/details.ts";
import { mediaKeysOf } from "../../media/core/media-writes.ts";
import { storeMedia } from "../../media/core/store-media.ts";
import { placePostText } from "../../thread/core/post-text-files.ts";
import { postTextOf as storedTextOf } from "../../thread/core/post-text.ts";
import type { StoredThread } from "../../thread/core/stored-thread.ts";
import { threadMatch } from "../../thread/core/thread-read.ts";
import { publishFetched } from "./item-publish.ts";
import type { FetchedContent } from "./item-publish.ts";
import { fetchedThread, isRetryable, postTextOf } from "./settle.ts";

type Fresh = Readonly<{
  postText: string | null;
  thread: Readonly<Pick<StoredThread, "nodes" | "linkedUrl">> | null;
}>;

const NOT_COMPARED = { unchangedAt: null, sameTextAt: null } as const;

async function storedPostText(ports: JobPorts, itemId: number): Promise<string | null> {
  const [item] = await ports.db
    .select({ postText: items.postText, postTextKey: items.postTextKey })
    .from(items)
    .where(eq(items.id, itemId));

  return item === undefined ? null : storedTextOf(ports.files, itemId, item);
}

function stableText(text: string | null, itemId: number): string | null {
  return text === null ? null : withoutImageAttempts(text, itemId);
}

async function generationOf(db: Database, itemId: number): Promise<number | null> {
  const [item] = await db
    .select({ generation: items.generation })
    .from(items)
    .where(eq(items.id, itemId));

  return item?.generation ?? null;
}

async function compared(
  ports: JobPorts,
  itemId: number,
  fresh: Fresh,
): Promise<Readonly<Pick<FetchedContent, "unchangedAt" | "sameTextAt">>> {
  const [storedText, thread, generation] = await Promise.all([
    storedPostText(ports, itemId),
    threadMatch(ports.db, itemId, fresh.thread),
    generationOf(ports.db, itemId),
  ]);

  const same = thread.same && stableText(storedText, itemId) === stableText(fresh.postText, itemId);

  return { unchangedAt: same ? thread.digestAt : null, sameTextAt: same ? generation : null };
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

  const [placed, replacedMedia, same] = await Promise.all([
    placePostText(ports, job, postText),
    postText === undefined ? [] : mediaKeysOf(ports.db, job.itemId),
    postText === undefined
      ? NOT_COMPARED
      : compared(ports, job.itemId, {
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
    ...same,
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
