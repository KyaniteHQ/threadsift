import type { SuppliedDigest } from "../../../core/contract/digest-schema.ts";
import type { XReadNote } from "../../../core/contract/x-read-note.ts";
import { NO_FILES } from "../../../core/jobs/job-outcome.ts";
import type { ClaimedIntakeJob, JobPorts } from "../../../core/jobs/job-outcome.ts";
import type { Concluded } from "../../source/core/details.ts";
import type { StoredThread } from "../../source/core/stored-thread.ts";
import { publishFetched } from "./item-publish.ts";
import type { FetchedContent } from "./item-publish.ts";
import { placePostText } from "./post-text-files.ts";
import type { PlacedText } from "./post-text-files.ts";
import { replacedContent } from "./replaced-content.ts";
import type { ReplacedContent } from "./replaced-content.ts";
import { fetchedThread, postTextOf } from "./settle.ts";
import { storeMedia } from "./store-media.ts";
import type { StoredConcluded } from "./store-media.ts";

const TEXT_KEPT = { kind: "unread" } as const;

const TEXT_UNCHANGED: PlacedText = { columns: null, files: NO_FILES };

function keepsHeldText(
  { fetched }: Readonly<{ fetched: StoredConcluded }>,
  replaced: Readonly<ReplacedContent> | undefined,
): StoredConcluded | null {
  const [[item]] = replaced?.text ?? [[]];

  if (item?.held !== true || fetched.status !== "ok") return null;

  return fetched.found.content?.kind === "link"
    ? { ...fetched, found: { ...fetched.found, title: null, content: TEXT_KEPT } }
    : null;
}

async function settledContent(
  ports: JobPorts,
  job: Readonly<ClaimedIntakeJob>,
  fetched: Readonly<Concluded>,
  deadline: AbortSignal,
  supplied: Readonly<SuppliedDigest> | null,
): Promise<FetchedContent> {
  const stored = await storeMedia(ports, job, fetched, deadline);
  const postText = postTextOf(stored.fetched);
  const text =
    postText === undefined
      ? undefined
      : { postText, replaced: await replacedContent(ports.db, job.itemId) };
  const kept = keepsHeldText(stored, text?.replaced);

  if (kept !== null) {
    return { concluded: kept, columns: null, images: [], files: NO_FILES, supplied };
  }

  const placed =
    text === undefined
      ? TEXT_UNCHANGED
      : await placePostText(ports, job, text.postText, text.replaced.files);

  return {
    concluded: stored.fetched,
    columns: placed.columns,
    images: stored.rows,
    files: {
      written: [...placed.files.written, ...stored.written],
      superseded: placed.files.superseded,
    },
    replaced: text?.replaced,
    supplied,
  };
}

export async function settledFetch(
  ports: JobPorts,
  job: Readonly<ClaimedIntakeJob>,
  fetched: Readonly<Concluded>,
  deadline: AbortSignal,
  supplied: Readonly<SuppliedDigest> | null,
) {
  return publishFetched(ports, job, await settledContent(ports, job, fetched, deadline, supplied));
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
