import { eq, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { SuppliedDigest } from "../../../core/contract/digest-schema.ts";
import { pageDiscarded } from "../../../core/kernel/captured-page.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type {
  AnchoredOutcome,
  JobFiles,
  SettledOutcome,
} from "../../../core/kernel/job-outcome.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { items } from "../../../core/kernel/schema.ts";
import { DROP_SUPPLIED, suppliedChangeOf } from "../../../core/kernel/supplied-digest.ts";
import type { MediaRowValue } from "../../media/core/article-images.ts";
import type { Concluded } from "../../media/core/details.ts";
import { mediaWrites } from "../../media/core/media-writes.ts";
import { ownerOfItem, threadWrites } from "../../thread/core/thread-store.ts";
import { settledSequence, storedSequence } from "./publish-sequence.ts";
import type { ItemAt } from "./publish-sequence.ts";
import { fetchedRepository, repositoryWrites } from "./repositories.ts";
import { settle } from "./settle.ts";
import { compared } from "./text-compared.ts";

export interface FetchedContent {
  readonly concluded: Concluded;
  readonly title: string | null;
  readonly columns: Readonly<{ postText: string | null; postTextKey: string | null }> | null;
  readonly images: ReadonlyArray<MediaRowValue>;
  readonly files: JobFiles;
  readonly supplied: SuppliedDigest | null;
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
  ports: Readonly<Pick<Ports, "db" | "files">>,
  job: Readonly<{ itemId: number }>,
  content: Readonly<FetchedContent>,
): Promise<SettledOutcome> | SettledOutcome {
  const { db } = ports;
  const { concluded, title, columns, images, files, supplied } = content;
  const { postText, ...settled } = settle(concluded, title, Date.now());
  const archived = archivedOf(concluded);
  const storesText = (postText !== undefined && postText !== null) || archived !== null;

  const at: ItemAt = {
    where: eq(items.id, job.itemId),
    owner: ownerOfItem(job.itemId),
  };
  const sequence = {
    fields: { ...settled, ...columns },
    supplied: storesText ? suppliedChangeOf(supplied) : DROP_SUPPLIED,
    closing: [pageDiscarded(db, sql`${job.itemId}`)],
    beforeParts: [],
    afterParts: [
      ...fetchedRows(db, job.itemId, concluded, archived, images),
      ...(postText === undefined ? [] : mediaWrites(db, job.itemId, images)),
    ],
    files,
  };

  if (postText === undefined) return settledSequence(db, at, sequence);

  const stored = async (): Promise<AnchoredOutcome> =>
    storedSequence(
      db,
      at,
      {
        ...sequence,
        postText,
        nodes: archived?.thread.nodes,
        compared: await compared(ports, job.itemId, {
          postText,
          thread: archived?.thread ?? null,
          description: fetchedRepository(concluded)?.description ?? null,
        }),
        digestsAgain: false,
      },
      stored,
    );

  return stored();
}
