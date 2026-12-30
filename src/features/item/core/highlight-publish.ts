import { eq } from "drizzle-orm";

import type { AnchoredOutcome, SettledOutcome } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { items } from "../../../core/schema/schema.ts";
import { anchorReadsAt, anchoredOutcomeAt } from "./highlight-anchoring.ts";
import type { AnchorSnapshot, Displayed } from "./highlight-anchoring.ts";
import type { DisplayedAfter } from "./highlight-places.ts";
import { commentPartWrites } from "./search-comments.ts";
import { highlightedComments } from "./thread-selection.ts";
import type { ThreadAt } from "./thread-selection.ts";
import { leftOutPostsCarried } from "./x-post-rows.ts";

export type { AnchorSnapshot } from "./highlight-anchoring.ts";
export { snapshotOf } from "./highlight-anchoring.ts";

interface Publication {
  readonly itemId: number;
  readonly displayed: Displayed;
}

export function anchorReads(db: Database, itemId: number) {
  return anchorReadsAt(db, eq(items.id, itemId));
}

export function commentIdsOf(snapshot: Readonly<AnchorSnapshot>): Array<string> {
  return [...new Set(snapshot.highlights.flatMap(({ commentId }) => commentId ?? []))];
}

export function anchoredOutcome(
  db: Database,
  outcome: SettledOutcome,
  { itemId, displayed }: Readonly<Publication>,
  taken?: Readonly<AnchorSnapshot>,
): Promise<AnchoredOutcome> {
  const owner = eq(items.id, itemId);

  return anchoredOutcomeAt(
    db,
    outcome,
    { owner, displayed, also: (_, { comments }) => commentPartWrites(db, owner, comments) },
    taken,
  );
}

export function anchoredOnKeptComments(
  db: Database,
  outcome: SettledOutcome,
  digested: Readonly<ThreadAt>,
  comments: NonNullable<DisplayedAfter["comments"]>,
  taken?: Readonly<AnchorSnapshot>,
): Promise<AnchoredOutcome> {
  const owner = eq(items.id, digested.itemId);
  const displayed: Displayed = async (current) => ({
    comments: [...comments, ...(await highlightedComments(db, digested, commentIdsOf(current)))],
  });

  const also = (
    { leftOut, highlights }: Readonly<AnchorSnapshot>,
    after: Readonly<DisplayedAfter>,
  ) => [
    ...commentPartWrites(db, owner, after.comments),
    ...(highlights.some(({ commentId }) => commentId === null)
      ? leftOutPostsCarried(db, digested.itemId, leftOut)
      : []),
  ];

  return anchoredOutcomeAt(db, outcome, { owner, displayed, also }, taken);
}
