import type { ReaderDigest } from "../../../core/contract/digest-schema.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { isReadableDigest, readStoredDigest } from "../../../core/kernel/digest-stored.ts";
import { logFailure } from "../../../core/kernel/failure-log.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { sizedImagesOf } from "../../media/core/media-reads.ts";
import { postTextOf } from "../../thread/core/post-text.ts";
import { commentsOf, keptNodesOf } from "../../thread/core/thread-read.ts";
import { detailReads } from "./detail-reads.ts";
import { highlightsViewOf } from "./highlights.ts";
import { noteViewOf } from "./notes.ts";

type DetailResults =
  Awaited<ReturnType<typeof detailReads>> extends readonly [...infer Shared, unknown]
    ? Shared
    : never;

function readerDigest(
  id: number,
  stored: string | undefined,
  tagRows: ReadonlyArray<Readonly<{ name: string }>>,
): ReaderDigest | null {
  if (stored === undefined) return null;

  const read = readStoredDigest(stored);

  if (!isReadableDigest(read)) {
    logFailure("item-digest-unreadable", { itemId: id }, read.cause);

    return null;
  }

  const { summary, keyPoints, commentsRead } = read.digest;

  return { summary, keyPoints, commentsRead, tags: tagRows.map((tag) => tag.name) };
}

export async function readDetail<Extra extends ReadonlyArray<unknown>>(
  { db, files }: Readonly<Pick<Ports, "db" | "files">>,
  id: number,
  read: (db: Database, id: number) => Promise<readonly [...DetailResults, ...Extra]>,
) {
  const [
    [row],
    [stored],
    tagRows,
    [repository],
    threadRows,
    threadReport,
    held,
    [note],
    sizes,
    related,
    ...extra
  ] = await read(db, id);

  if (row === undefined) return row;

  const { revision, postTextKey, topicId: _topicId, ...columns } = row;
  const postText = await postTextOf(files, id, { postText: columns.postText, postTextKey });
  const digest = { outcome: columns.digestOutcome, stored: stored !== undefined };

  return {
    row,
    extra,
    keptNodes: () => keptNodesOf(threadRows, threadReport, revision, digest),
    textLost: postText === null && postTextKey !== null,
    item: {
      ...columns,
      postText,
      digest: readerDigest(id, stored?.digest, tagRows),
      repository: repository ?? null,
      images: sizedImagesOf(sizes),
      comments: commentsOf(threadRows, threadReport, revision, digest),
      link: threadReport[0]?.link ?? null,
      highlights: highlightsViewOf(held, {
        post: revision,
        comments: threadReport[0]?.generation ?? null,
      }),
      note: noteViewOf(note),
      related,
    },
  };
}

export type ItemDetail = NonNullable<Awaited<ReturnType<typeof getItem>>>;

export async function getItem(ports: Readonly<Pick<Ports, "db" | "files">>, id: number) {
  const first = await readDetail(ports, id, detailReads);
  const read = first?.textLost === true ? await readDetail(ports, id, detailReads) : first;

  if (read === undefined) return read;

  const [openPick] = read.extra;

  return { ...read.item, relatedPending: openPick.length > 0 };
}
