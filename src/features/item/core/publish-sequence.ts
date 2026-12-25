import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { digestAfterFetch, digestCarried } from "../../../core/digest-state/digest-opening.ts";
import { aheadDigestDeletes } from "../../../core/digest-state/digest-stored.ts";
import { suppliedChanged } from "../../../core/digest-state/supplied-digest.ts";
import type { SuppliedChange } from "../../../core/digest-state/supplied-digest.ts";
import type { AnchoredOutcome, JobFiles, SettledOutcome } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { items } from "../../../core/schema/schema.ts";
import type { ItemRow } from "../../../core/schema/schema.ts";
import { STALE } from "../../../core/vault-queue/vault-stale.ts";
import type { StoredThread } from "../../thread/core/stored-thread.ts";
import type { Owner } from "../../thread/core/thread-store.ts";
import { anchoredOutcome, displayedBesideThread } from "./highlight-publish.ts";
import type { AnchorSnapshot } from "./highlight-publish.ts";
import { itemTextReplaced } from "./item-text-replaced.ts";
import { fetchedPartWrites } from "./search.ts";
import type { Settled } from "./settle.ts";
import { comparedHolds, isReplaced } from "./text-compared.ts";
import type { Compared } from "./text-compared.ts";

export interface ItemAt {
  readonly where: SQL;
  readonly owner: Owner;
}

interface Sequence {
  readonly fields: Readonly<Settled> & Readonly<Partial<Pick<ItemRow, "postTextKey">>>;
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
}

function textWrites(
  db: Database,
  { where, owner }: Readonly<ItemAt>,
  { compared, digestsAgain }: Readonly<StoredText>,
): ReadonlyArray<BatchItem<"sqlite">> {
  const keptAt = !digestsAgain && compared.at !== null && compared.digestKept ? compared.at : null;
  const { writes: digest } = digestAfterFetch(db, {
    itemId: owner.id,
    unchanged: keptAt !== null,
  });

  if (!isReplaced(compared)) return [...digest, ...STALE.itemChanged(db, where)];

  return [
    ...(keptAt === null ? [] : [digestCarried(db, owner, keptAt)]),
    ...digest,
    ...(compared.at !== null && compared.held
      ? itemTextReplaced(db, where, "other-text")
      : STALE.itemChanged(db, where)),
  ];
}

function sequenced(
  db: Database,
  at: Readonly<ItemAt>,
  { fields, supplied, closing, beforeParts, afterParts, files }: Readonly<Sequence>,
  text: Readonly<StoredText> | null,
): SettledOutcome {
  const { where, owner } = at;
  const { title } = fields;
  const stores = text !== null;
  const raised = stores && isReplaced(text.compared);

  return {
    writes: [
      ...(title === undefined && !stores
        ? []
        : STALE.fetchedTitle(db, where, { title, replaces: stores })),
      ...closing,
      ...(stores ? aheadDigestDeletes(db, owner) : []),
      db
        .update(items)
        .set(raised ? { ...fields, generation: sql`${items.generation} + 1` } : fields)
        .where(where),
      ...suppliedChanged(db, where, supplied),
      ...beforeParts,
      ...(title === undefined
        ? []
        : fetchedPartWrites(db, where, { title, postText: text?.postText })),
      ...afterParts,
      ...(text === null ? [] : textWrites(db, at, text)),
      ...(fields.fetch === "ok" && !stores ? STALE.itemChanged(db, where) : []),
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
  const anchored = await anchoredOutcome(
    db,
    sequenced(db, at, sequence, sequence),
    {
      owner: at.where,
      displayed: displayedBesideThread({ post: sequence.postText, comments: sequence.nodes }),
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
