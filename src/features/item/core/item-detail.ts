import type { DigestLines, ReaderDigest } from "../../../core/contract/digest-schema.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { readAgainOnce } from "../../../core/kernel/read-again.ts";
import { libraryName } from "../../../core/library-hold/library-identity.ts";
import { detailReads } from "./detail-reads.ts";
import { highlightsViewOf } from "./highlights.ts";
import { sizedImagesOf } from "./media-reads.ts";
import { noteViewOf } from "./notes.ts";
import { postTextOf } from "./post-text.ts";
import { threadView } from "./thread-read.ts";

type DetailResults = Awaited<ReturnType<typeof detailReads>>;

type StoredRow = DigestLines & {
  readonly commentsRead: number | null;
};

function readerDigest(stored: StoredRow | undefined): ReaderDigest | null {
  if (stored === undefined) return null;

  const { commentsRead, ...lines } = stored;

  return {
    ...lines,
    ...(commentsRead === null ? null : { commentsRead }),
  };
}

function readerColumns(row: DetailResults[0][number]) {
  const { postRevision: _revision, postTextKey: _key, textLocation: _location, ...columns } = row;
  return columns;
}

async function readDetail({ db, files }: Readonly<Pick<Ports, "db" | "files">>, id: number) {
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
    openPick,
    library,
  ] = await detailReads(db, id);

  if (row === undefined) return row;

  const { postRevision, postTextKey } = row;
  const columns = readerColumns(row);
  const postText = await postTextOf(files, id, row);
  const thread = threadView.shown(threadRows, threadReport, {
    outcome: columns.digestOutcome,
    stored: stored !== undefined,
  });

  return {
    library: libraryName(library),
    item: {
      ...columns,
      postText,
      textLost: postText === null && postTextKey !== null,
      tags: tagRows.map(({ name }) => name),
      tagKeys: tagRows.map(({ key }) => key),
      digest: readerDigest(stored),
      repository: repository ?? null,
      images: sizedImagesOf(sizes),
      comments: thread.comments,
      highlights: highlightsViewOf(held, {
        post: postRevision,
        comments: thread.generation,
      }),
      note: noteViewOf(note),
      related,
      relatedPending: openPick.length > 0,
    },
  };
}

export type ItemDetail = NonNullable<Awaited<ReturnType<typeof getItem>>>["item"];

export function getItem(ports: Readonly<Pick<Ports, "db" | "files">>, id: number) {
  return readAgainOnce(
    () => readDetail(ports, id),
    (detail) => detail?.item.textLost === true,
  );
}
