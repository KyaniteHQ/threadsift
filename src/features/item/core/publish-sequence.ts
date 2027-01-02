import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { communityOf } from "../../../core/contract/link-place.ts";
import { postMarkdown } from "../../../core/contract/pasted-text-contract.ts";
import { digestAfterFetch, digestCarried } from "../../../core/digest-state/digest-opening.ts";
import { aheadDigestDeletes, hasAheadDigest } from "../../../core/digest-state/digest-stored.ts";
import { suppliedChanged } from "../../../core/digest-state/supplied-digest.ts";
import type { SuppliedChange } from "../../../core/digest-state/supplied-digest.ts";
import type { AnchoredOutcome, JobFiles, SettledOutcome } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { items } from "../../../core/schema/schema.ts";
import type { ItemRow } from "../../../core/schema/schema.ts";
import type { StoredThread } from "../../source/core/stored-thread.ts";
import { anchoredOutcomeAt, displayedBesideThread } from "./highlight-anchoring.ts";
import type { AnchorSnapshot } from "./highlight-anchoring.ts";
import { commentPartWrites } from "./search-comments.ts";
import { fetchedPartWrites } from "./search.ts";
import type { Settled } from "./settle.ts";
import { comparedHolds, isReplaced } from "./text-compared.ts";
import type { Compared } from "./text-compared.ts";
import type { Owner } from "./thread-store.ts";
import { leftOutPostsCleared } from "./x-post-rows.ts";

export interface ItemAt {
  readonly where: SQL;
  readonly owner: Owner;
}

type HandText = Partial<Settled> & Pick<ItemRow, "postText" | "reason" | "source" | "topicId">;

interface Sequence {
  readonly fields: Readonly<Settled | HandText> & Readonly<Partial<Pick<ItemRow, "postTextKey">>>;
  readonly link?: Readonly<Pick<ItemRow, "source" | "originalUrl">>;
  readonly supplied: SuppliedChange;
  readonly closing: ReadonlyArray<BatchItem<"sqlite">>;
  readonly beforeParts: ReadonlyArray<BatchItem<"sqlite">>;
  readonly afterParts: ReadonlyArray<BatchItem<"sqlite">>;
  readonly files: JobFiles;
}

interface StoredText {
  readonly postText: string | null;
  readonly nodes: StoredThread["nodes"] | undefined;
  readonly compared: Compared;
  readonly digestsAgain: boolean;
  readonly formerPost?: string | undefined;
}

function textWrites(
  db: Database,
  owner: Owner,
  { compared, digestsAgain }: Readonly<StoredText>,
): ReadonlyArray<BatchItem<"sqlite">> {
  const keptAt = !digestsAgain && compared.at !== null && compared.digestKept ? compared.at : null;
  const { writes: digest } = digestAfterFetch(db, {
    itemId: owner.id,
    unchanged: keptAt !== null,
  });

  if (!isReplaced(compared)) return digest;

  return keptAt === null ? digest : [digestCarried(db, owner, keptAt), ...digest];
}

function shownCommunity(
  community: string | null | undefined,
  link: Sequence["link"],
): string | null | undefined {
  return community === undefined || link?.source !== "reddit"
    ? undefined
    : communityOf({ ...link, community });
}

function sequenced(
  db: Database,
  at: Readonly<ItemAt>,
  { fields, link, supplied, closing, beforeParts, afterParts, files }: Readonly<Sequence>,
  text: Readonly<StoredText> | null,
): SettledOutcome {
  const { where, owner } = at;
  const { title, author } = fields;
  const stores = text !== null;
  const raised = stores && isReplaced(text.compared);

  return {
    writes: [
      ...closing,
      ...(stores
        ? [
            leftOutPostsCleared(db, owner.id, hasAheadDigest(owner.id)),
            ...aheadDigestDeletes(db, owner),
          ]
        : []),
      db
        .update(items)
        .set(raised ? { ...fields, generation: sql`${items.generation} + 1` } : fields)
        .where(where),
      ...suppliedChanged(db, where, supplied),
      ...beforeParts,
      ...fetchedPartWrites(db, where, {
        source: fields.source,
        title,
        author,
        community: shownCommunity(fields.community, link),
        postText: text?.postText,
      }),
      ...afterParts,
      ...(text === null ? [] : textWrites(db, owner, text)),
    ],
    files,
  };
}

export function settledSequence(
  db: Database,
  at: Readonly<ItemAt>,
  sequence: Readonly<Sequence>,
): SettledOutcome {
  return sequenced(db, at, sequence, null);
}

export async function storedSequence(
  db: Database,
  at: Readonly<ItemAt>,
  sequence: Readonly<Sequence & StoredText>,
  rebuild: () => Promise<AnchoredOutcome>,
  taken?: Readonly<AnchorSnapshot>,
): Promise<AnchoredOutcome> {
  const anchored = await anchoredOutcomeAt(
    db,
    sequenced(db, at, sequence, sequence),
    {
      owner: at.where,
      displayed: displayedBesideThread({
        post: postMarkdown(sequence.fields.source, sequence.postText ?? ""),
        comments: sequence.nodes,
        formerPost: sequence.formerPost,
      }),
      also: () => commentPartWrites(db, at.where, sequence.nodes),
    },
    taken,
  );

  return {
    ...anchored,
    precondition: {
      holds: sql`${comparedHolds(at.where, sequence.compared)} and ${anchored.precondition.holds}`,
      rebuild,
    },
  };
}
