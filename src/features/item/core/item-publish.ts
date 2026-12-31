import { eq, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { SuppliedDigest } from "../../../core/contract/digest-schema.ts";
import { communityName, communityOf } from "../../../core/contract/link-place.ts";
import { parseLink } from "../../../core/contract/links.ts";
import { X_POST_ABSENT } from "../../../core/contract/x-read-note.ts";
import { digestAfterFetch } from "../../../core/digest-state/digest-opening.ts";
import { DROP_SUPPLIED, suppliedChangeOf } from "../../../core/digest-state/supplied-digest.ts";
import type {
  AnchoredOutcome,
  ClaimedIntakeJob,
  JobFiles,
  SettledOutcome,
} from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { items } from "../../../core/schema/schema.ts";
import type { Concluded } from "../../source/core/details.ts";
import type { MediaRowValue } from "./article-images.ts";
import { pageDiscarded } from "./captured-page.ts";
import { sentDigestUsed, unreadPageDigestDropped } from "./fetch-result.ts";
import { mediaWrites } from "./media-writes.ts";
import type { PlacedText } from "./post-text-files.ts";
import { settledSequence, storedSequence } from "./publish-sequence.ts";
import type { ItemAt } from "./publish-sequence.ts";
import type { ReplacedContent } from "./replaced-content.ts";
import { fetchedRepository, repositoryWrites } from "./repositories.ts";
import { settle } from "./settle.ts";
import { compared, comparedOf } from "./text-compared.ts";
import { ownerOfItem, threadWrites } from "./thread-store.ts";

export interface FetchedContent {
  readonly concluded: Concluded;
  readonly columns: PlacedText["columns"];
  readonly images: ReadonlyArray<MediaRowValue>;
  readonly files: JobFiles;
  readonly supplied: SuppliedDigest | null;
  readonly replaced?: ReplacedContent | undefined;
}

function threadContentOf(concluded: Readonly<Concluded>) {
  return concluded.status === "ok" && concluded.found.content?.kind === "thread"
    ? concluded.found.content
    : null;
}

function fetchedRows(
  db: Database,
  itemId: number,
  concluded: Readonly<Concluded>,
  found: ReturnType<typeof threadContentOf>,
): ReadonlyArray<BatchItem<"sqlite">> {
  const repository = fetchedRepository(concluded);

  return [
    ...(repository === null ? [] : repositoryWrites(db, itemId, repository)),
    ...(found === null ? [] : threadWrites(db, ownerOfItem(itemId), found.thread)),
  ];
}

async function shownCommunityOf(
  db: Database,
  { itemId, address }: Readonly<Pick<ClaimedIntakeJob, "itemId" | "address">>,
  community: string | null | undefined,
): Promise<string | null | undefined> {
  if (community === undefined || parseLink(address).source !== "reddit") return undefined;

  if (community !== null) return communityName(community);

  const [link] = await db
    .select({ source: items.source, originalUrl: items.originalUrl })
    .from(items)
    .where(eq(items.id, itemId));

  return link === undefined ? undefined : communityOf({ ...link, community });
}

export async function publishFetched(
  ports: Readonly<Pick<Ports, "db" | "files">>,
  job: Readonly<Pick<ClaimedIntakeJob, "itemId" | "address">>,
  content: Readonly<FetchedContent>,
): Promise<SettledOutcome> {
  const { db } = ports;
  const { concluded, columns, images, files, supplied, replaced } = content;
  const { postText, ...settled } = settle(concluded, Date.now());
  const found = threadContentOf(concluded);
  const keepsText = concluded.status === "ok" && concluded.found.content?.kind === "unread";
  const storesText = (postText !== undefined && postText !== null) || found !== null;

  const at: ItemAt = {
    where: eq(items.id, job.itemId),
    owner: ownerOfItem(job.itemId),
  };
  const sequence = {
    fields: { ...settled, ...columns },
    shownCommunity: await shownCommunityOf(db, job, settled.community),
    supplied: concluded.note === X_POST_ABSENT.note ? DROP_SUPPLIED : suppliedChangeOf(supplied),
    closing: [
      ...(storesText ? [] : [unreadPageDigestDropped(db, job.itemId)]),
      pageDiscarded(db, sql`${job.itemId}`),
    ],
    beforeParts: [],
    afterParts: [
      ...(postText === undefined ? [] : mediaWrites(db, job.itemId, images)),
      ...fetchedRows(db, job.itemId, concluded, found),
      ...(keepsText ? digestAfterFetch(db, { itemId: job.itemId, unchanged: true }).writes : []),
      ...(storesText || keepsText ? [] : sentDigestUsed(db, job.itemId)),
    ],
    files,
  };

  if (postText === undefined) return settledSequence(db, at, sequence);

  const fresh = {
    postText,
    thread: found?.thread ?? null,
    description: fetchedRepository(concluded)?.description ?? null,
  };

  const stored = async (read?: Readonly<ReplacedContent>): Promise<AnchoredOutcome> =>
    storedSequence(
      db,
      at,
      {
        ...sequence,
        postText,
        nodes: found?.thread.nodes,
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
