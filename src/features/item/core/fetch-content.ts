import type { SuppliedDigest } from "../../../core/contract/digest-schema.ts";
import type { XReadNote } from "../../../core/contract/x-read-note.ts";
import type { ClaimedIntakeJob, JobPorts } from "../../../core/kernel/job-outcome.ts";
import type { Concluded } from "../../media/core/details.ts";
import { mediaKeysOf } from "../../media/core/media-writes.ts";
import { storeMedia } from "../../media/core/store-media.ts";
import { placePostText } from "../../thread/core/post-text-files.ts";
import type { StoredThread } from "../../thread/core/stored-thread.ts";
import { publishFetched } from "./item-publish.ts";
import type { FetchedContent } from "./item-publish.ts";
import { fetchedRepository } from "./repositories.ts";
import { fetchedThread, isRetryable, postTextOf } from "./settle.ts";
import { NOT_COMPARED, compared, currentItem } from "./text-compared.ts";

async function settledContent(
  ports: JobPorts,
  job: Readonly<ClaimedIntakeJob>,
  fetched: Readonly<Concluded>,
  title: string | null,
  deadline: AbortSignal,
  supplied: Readonly<SuppliedDigest> | null,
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
          description: fetchedRepository(stored.fetched)?.description ?? null,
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
    supplied,
    ...same,
  };
}

export async function settledFetch(
  ports: JobPorts,
  job: Readonly<ClaimedIntakeJob>,
  fetched: Readonly<Concluded>,
  deadline: AbortSignal,
  supplied: Readonly<SuppliedDigest> | null,
) {
  const title = isRetryable(fetched.status)
    ? ((await currentItem(ports.db, job.itemId))?.title ?? null)
    : null;

  return publishFetched(
    ports.db,
    job,
    await settledContent(ports, job, fetched, title, deadline, supplied),
  );
}

export function settledThread(
  ports: JobPorts,
  job: Readonly<ClaimedIntakeJob>,
  thread: Readonly<StoredThread>,
  deadline: AbortSignal,
  supplied: Readonly<SuppliedDigest> | null,
  note: XReadNote | null = null,
) {
  return settledFetch(ports, job, fetchedThread(thread, note), deadline, supplied);
}
