import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Database } from "../../../core/kernel/database.ts";
import { digestAfterFetch } from "../../../core/kernel/digest-opening.ts";
import { aheadDigestDeletes } from "../../../core/kernel/digest-stored.ts";
import type {
  AnchoredOutcome,
  JobFiles,
  SettledOutcome,
} from "../../../core/kernel/job-outcome.ts";
import { items } from "../../../core/kernel/schema.ts";
import type { ItemRow } from "../../../core/kernel/schema.ts";
import { suppliedChanged } from "../../../core/kernel/supplied-digest.ts";
import type { SuppliedChange } from "../../../core/kernel/supplied-digest.ts";
import { STALE } from "../../../core/kernel/vault-stale.ts";
import { digestReusedWrites } from "../../thread/core/digest-reuse.ts";
import type { StoredThread } from "../../thread/core/stored-thread.ts";
import type { Owner } from "../../thread/core/thread-store.ts";
import { anchoredOutcome, displayedBesideThread } from "./highlight-publish.ts";
import type { AnchorSnapshot } from "./highlight-publish.ts";
import { itemTextReplaced } from "./item-text-replaced.ts";
import { fetchedPartWrites } from "./search.ts";
import type { Settled } from "./settle.ts";

export interface ItemAt {
  readonly where: SQL;
  readonly owner: Owner;
}

interface Sequence {
  readonly fields: Readonly<Settled> & Readonly<Partial<Pick<ItemRow, "postTextKey">>>;
  readonly postText: string | null | undefined;
  readonly supplied: SuppliedChange;
  readonly unchangedAt: number | null;
  readonly sameTextAt: number | null;
  readonly nodes: StoredThread["nodes"] | undefined;
  readonly closing: ReadonlyArray<BatchItem<"sqlite">>;
  readonly beforeParts: ReadonlyArray<BatchItem<"sqlite">>;
  readonly afterParts: ReadonlyArray<BatchItem<"sqlite">>;
  readonly files: JobFiles;
}

function sequenced(
  db: Database,
  { where, owner }: Readonly<ItemAt>,
  {
    fields,
    postText,
    supplied,
    unchangedAt,
    sameTextAt,
    closing,
    beforeParts,
    afterParts,
    files,
  }: Readonly<Sequence>,
): SettledOutcome {
  const { title } = fields;
  const replaces = postText !== undefined;
  const comparedAt = unchangedAt ?? sameTextAt;

  return {
    writes: [
      ...(title === undefined && !replaces
        ? []
        : STALE.fetchedTitle(db, where, { title, replaces })),
      ...closing,
      ...(replaces ? aheadDigestDeletes(db, owner) : []),
      db
        .update(items)
        .set({
          ...fields,
          generation: replaces ? sql`${items.generation} + 1` : items.generation,
        })
        .where(where),
      ...suppliedChanged(db, where, supplied),
      ...beforeParts,
      ...(title === undefined ? [] : fetchedPartWrites(db, where, { title, postText })),
      ...afterParts,
      ...(comparedAt === null ? [] : digestReusedWrites(db, owner, comparedAt)),
      ...(replaces
        ? digestAfterFetch(db, { itemId: owner.id, unchanged: unchangedAt !== null })
        : []),
      ...(replaces ? itemTextReplaced(db, where, sameTextAt) : []),
      ...(fields.fetch === "ok" && !replaces ? STALE.itemChanged(db, where) : []),
    ],
    files,
  };
}

export function anchoredSequence(
  db: Database,
  at: Readonly<ItemAt>,
  sequence: Readonly<Sequence & { readonly postText: string | null }>,
  taken?: Readonly<AnchorSnapshot>,
): Promise<AnchoredOutcome> {
  return anchoredOutcome(
    db,
    sequenced(db, at, sequence),
    {
      owner: at.where,
      displayed: displayedBesideThread({ post: sequence.postText, comments: sequence.nodes }),
    },
    taken,
  );
}

export function settledSequence(
  db: Database,
  at: Readonly<ItemAt>,
  sequence: Readonly<Sequence>,
): Promise<SettledOutcome> | SettledOutcome {
  return sequence.postText === undefined
    ? sequenced(db, at, sequence)
    : anchoredSequence(db, at, { ...sequence, postText: sequence.postText });
}
