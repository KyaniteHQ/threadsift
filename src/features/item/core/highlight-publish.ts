import { eq } from "drizzle-orm";

import type { AnchoredOutcome, SettledOutcome } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { items } from "../../../core/schema/schema.ts";
import { anchorReadsAt, anchoredOutcomeAt } from "./highlight-anchoring.ts";
import type { AnchorSnapshot, Displayed } from "./highlight-anchoring.ts";

export type { AnchorSnapshot } from "./highlight-anchoring.ts";
export { snapshotOf } from "./highlight-anchoring.ts";

export interface Publication {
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
  return anchoredOutcomeAt(db, outcome, { owner: eq(items.id, itemId), displayed }, taken);
}
