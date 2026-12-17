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

export async function fewerXRepliesThanStored(
  db: Database,
  itemId: number,
  thread: Readonly<StoredThread>,
): Promise<boolean> {
  const owner = ownerOfItem(itemId);

  return (
    (await fewerThanStored(db, owner, thread)) ||
    (await fewerFromOthersThanStored(db, owner, thread))
  );
}

export function holdsAtLeastStoredXReplies(itemId: number, thread: Readonly<StoredThread>) {
  return sql`${holdsAtLeastStored(itemId, repliesOf(thread))} and ${holdsAtLeastStoredFromOthers(itemId, thread)}`;
}
