import { and } from "drizzle-orm";

import { spellingOf } from "../../../core/contract/link-place.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { written } from "../../../core/library-hold/change.ts";
import { threadComments } from "../../../core/schema/schema.ts";
import { copiesOf, capturedFiles } from "../../../core/stored-files/item-file-objects.ts";
import { redigestedItemReads, withdrawnReplies } from "../../item/core/item-withdrawal.ts";
import { xRepliesDropped, xRepliesOf } from "../../thread/core/thread-removal.ts";
import { authorReads, authorWithdrawal } from "./x-author-withdraw.ts";
import type { AuthorsShown } from "./x-author-withdraw.ts";
import type { WithdrawPorts } from "./x-check-withdraw.ts";
import { dependentsWithdrawn, replyCopiesWithdrawn } from "./x-derived-withdraw.ts";
import type { TimedHolding } from "./x-part-withdraw.ts";
import { onceUnmoved, partWithdrawn, storedState } from "./x-part-withdraw.ts";
import { redigested } from "./x-redigest.ts";
import type { Withdrawn } from "./x-reply-withdraw.ts";
import { deletedFilesQuietly } from "./x-withdraw-files.ts";

function dropWrites(
  db: Database,
  itemId: number,
  replyIds: ReadonlyArray<string>,
  shown: Readonly<AuthorsShown>,
  {
    keptBodies,
    olderThreads,
  }: Readonly<{
    keptBodies: ReadonlyArray<string>;
    olderThreads: boolean;
  }>,
) {
  const people = authorWithdrawal(db, itemId, shown, { ids: new Set(replyIds), olderThreads });

  return {
    keys: people.keys,
    writes: [
      ...withdrawnReplies(db, itemId, { gone: replyIds, keptBodies }),
      xRepliesDropped(db, itemId, replyIds),
      ...people.writes,
    ],
  };
}

function replySnapshot(db: Database, itemId: number) {
  return db.batch([
    copiesOf(db, itemId),
    ...storedState(db, itemId),
    ...redigestedItemReads(db, itemId),
    db
      .select({ id: threadComments.id, body: threadComments.body, kept: threadComments.kept })
      .from(threadComments)
      .where(xRepliesOf(itemId))
      .orderBy(threadComments.position),
    ...authorReads(db, itemId),
  ] as const);
}

async function attempted(
  ports: Readonly<WithdrawPorts>,
  itemId: number,
  replyIds: ReadonlyArray<string>,
  now: number,
  holding: Readonly<TimedHolding>,
): Promise<Withdrawn> {
  const { db } = ports;
  const [copies, hold, [item], held, staying, stored, authors, posts, replies] =
    await replySnapshot(db, itemId);
  if (hold.length > 0) return "held";
  const gone = new Set(replyIds);
  const dropped = stored.filter(({ id }) => gone.has(id));

  if (item === undefined || dropped.length === 0) return "withdrawn";

  const rows = and(xRepliesOf(itemId), among(threadComments.id, replyIds));
  const redigest = dropped.some(({ kept }) => kept)
    ? redigested(db, itemId, { generation: item.generation, comments: { held, staying } })
    : null;
  const kept = stored.flatMap(({ id, kept: isKept, body }) =>
    isKept && !gone.has(id) && body !== null ? [body] : [],
  );
  const drop = dropWrites(
    db,
    itemId,
    replyIds,
    { authors, posts, replies },
    { keptBodies: redigest === null ? kept : [], olderThreads: redigest !== null },
  );
  const part = {
    address: spellingOf(item),
    revision: item.revision,
    dropped: written(drop.writes),
    dependents:
      redigest === null
        ? replyCopiesWithdrawn(db, itemId, replyIds, now)
        : dependentsWithdrawn(db, itemId, now),
    redigest,
    counted: { removed: db.$count(threadComments, rows), refreshed: 0 },
  };
  const withdrawn = await partWithdrawn(ports, itemId, part, { now, holding });

  if (withdrawn === "withdrawn") {
    await deletedFilesQuietly(ports, itemId, capturedFiles(drop.keys, copies));
  }

  return withdrawn;
}

export function droppedReplies(
  ports: Readonly<WithdrawPorts>,
  itemId: number,
  replyIds: ReadonlyArray<string>,
  now: number,
  holding: Readonly<TimedHolding>,
): Promise<Withdrawn> {
  return onceUnmoved(ports.db, holding, () => attempted(ports, itemId, replyIds, now, holding));
}
