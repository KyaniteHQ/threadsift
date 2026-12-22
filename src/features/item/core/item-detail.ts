import type { ReaderDigest } from "../../../core/contract/digest-schema.ts";
import type { Database } from "../../../core/kernel/database.ts";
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

type StoredRow = Readonly<Pick<ReaderDigest, "summary" | "keyPoints">> & {
  readonly commentsRead: number | null;
};

function readerDigest(
  stored: StoredRow | undefined,
  tagRows: ReadonlyArray<Readonly<{ name: string }>>,
): ReaderDigest | null {
  if (stored === undefined) return null;

  const { summary, keyPoints, commentsRead } = stored;

  return {
    summary,
    keyPoints,
    ...(commentsRead === null ? null : { commentsRead }),
    tags: tagRows.map((tag) => tag.name),
  };
}

function readerColumns(row: DetailResults[0][number]) {
  const {
    postRevision: _revision,
    postTextKey: _key,
    textLocation: _location,
    topicId: _topic,
    ...columns
  } = row;
  return columns;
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

  const { postRevision, postTextKey } = row;
  const columns = readerColumns(row);
  const postText = await postTextOf(files, id, row);
  const digest = { outcome: columns.digestOutcome, stored: stored !== undefined };

  return {
    row,
    extra,
    keptNodes: () => keptNodesOf(threadRows, threadReport, postRevision, digest),
    textLost: postText === null && postTextKey !== null,
    item: {
      ...columns,
      postText,
      digest: readerDigest(stored, tagRows),
      repository: repository ?? null,
      images: sizedImagesOf(sizes),
      comments: commentsOf(threadRows, threadReport, postRevision, digest),
      link: threadReport[0]?.link ?? null,
      highlights: highlightsViewOf(held, {
        post: postRevision,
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
