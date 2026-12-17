import { sql } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import type { StoredThread } from "../../thread/core/stored-thread.ts";
import {
  fewerFromOthersThanStored,
  fewerThanStored,
  holdsAtLeastStored,
  holdsAtLeastStoredFromOthers,
  ownerOfItem,
  repliesOf,
} from "../../thread/core/thread-store.ts";

type Compared = Pick<StoredThread, "nodes" | "followUps" | "author">;

export async function fewerXRepliesThanStored(
  db: Database,
  itemId: number,
  thread: Readonly<Compared>,
): Promise<boolean> {
  const owner = ownerOfItem(itemId);

  return (
    (await fewerThanStored(db, owner, thread)) ||
    (await fewerFromOthersThanStored(db, owner, thread))
  );
}

export function holdsAtLeastStoredXReplies(itemId: number, thread: Readonly<Compared>) {
  return sql`${holdsAtLeastStored(itemId, repliesOf(thread))} and ${holdsAtLeastStoredFromOthers(itemId, thread)}`;
}
