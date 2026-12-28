import { eq, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { SuppliedDigest } from "../../../core/contract/digest-schema.ts";
import { digestAfterFetch } from "../../../core/digest-state/digest-opening.ts";
import { DROP_SUPPLIED, suppliedChangeOf } from "../../../core/digest-state/supplied-digest.ts";
import type { AnchoredOutcome, JobFiles, SettledOutcome } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { items } from "../../../core/schema/schema.ts";
import type { Concluded } from "../../source/core/details.ts";
import type { MediaRowValue } from "./article-images.ts";
import { pageDiscarded } from "./captured-page.ts";
import { mediaWrites } from "./media-writes.ts";
import type { PlacedText } from "./post-text-files.ts";
import { settledSequence, storedSequence } from "./publish-sequence.ts";
import type { ItemAt } from "./publish-sequence.ts";
import type { ReplacedContent } from "./replaced-content.ts";
import { fetchedRepository, repositoryWrites } from "./repositories.ts";
import { settle } from "./settle.ts";
import type { StoredConcluded } from "./store-media.ts";
import { compared, comparedOf } from "./text-compared.ts";
import { ownerOfItem, threadWrites } from "./thread-store.ts";

export interface FetchedContent {
  readonly concluded: StoredConcluded;
  readonly columns: PlacedText["columns"];
  readonly images: ReadonlyArray<MediaRowValue>;
  readonly files: JobFiles;
  readonly supplied: SuppliedDigest | null;
  readonly replaced?: ReplacedContent | undefined;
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
): ReadonlyArray<BatchItem<"sqlite">> {
  const repository = fetchedRepository(concluded);

  return [
    ...(repository === null ? [] : repositoryWrites(db, itemId, repository)),
    ...(archived === null ? [] : threadWrites(db, ownerOfItem(itemId), archived.thread)),
  ];
}

export function publishFetched(
  ports: Readonly<Pick<Ports, "db" | "files">>,
  job: Readonly<{ itemId: number }>,
  content: Readonly<FetchedContent>,
): Promise<SettledOutcome> | SettledOutcome {
  const { db } = ports;
  const { concluded, columns, images, files, supplied, replaced } = content;
  const { postText, ...settled } = settle(concluded, Date.now());
  const archived = archivedOf(concluded);
  const keepsText = concluded.status === "ok" && concluded.found.content?.kind === "unread";
  const storesText = (postText !== undefined && postText !== null) || archived !== null;

  const at: ItemAt = {
    where: eq(items.id, job.itemId),
    owner: ownerOfItem(job.itemId),
  };
  const sequence = {
    fields: { ...settled, ...columns },
    supplied: storesText || keepsText ? suppliedChangeOf(supplied) : DROP_SUPPLIED,
    closing: [pageDiscarded(db, sql`${job.itemId}`)],
    beforeParts: [],
    afterParts: [
      ...(postText === undefined ? [] : mediaWrites(db, job.itemId, images)),
      ...fetchedRows(db, job.itemId, concluded, archived),
      ...(keepsText ? digestAfterFetch(db, { itemId: job.itemId, unchanged: true }).writes : []),
    ],
    files,
  };

  if (postText === undefined) return settledSequence(db, at, sequence);

  const fresh = {
    postText,
    thread: archived?.thread ?? null,
    description: fetchedRepository(concluded)?.description ?? null,
  };

  const stored = async (read?: Readonly<ReplacedContent>): Promise<AnchoredOutcome> =>
    storedSequence(
      db,
      at,
      {
        ...sequence,
        postText,
        nodes: archived?.thread.nodes,
        compared:
          read === undefined
            ? await compared(ports, job.itemId, fresh)
            : await comparedOf(ports.files, job.itemId, read.text, fresh),
        digestsAgain: false,
      },
      () => stored(),
      read?.anchors,
    );

  return stored(replaced);
}
