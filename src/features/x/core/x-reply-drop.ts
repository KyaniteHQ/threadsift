import { spellingOf } from "../../../core/contract/link-place.ts";
import { written } from "../../../core/library-hold/change.ts";
import { capturedFiles } from "../../../core/stored-files/item-file-objects.ts";
import { repliesWithdrawn } from "../../item/core/content-withdraw.ts";
import { repliesStored, replyWithdrawalRead } from "../../item/core/withdrawal-read.ts";
import type { WithdrawPorts } from "./x-check-withdraw.ts";
import { dependentsWithdrawn, replyCopiesWithdrawn } from "./x-derived-withdraw.ts";
import type { TimedHolding } from "./x-part-withdraw.ts";
import { onceUnmoved, partWithdrawn } from "./x-part-withdraw.ts";
import { redigested } from "./x-redigest.ts";
import type { Withdrawn } from "./x-reply-withdraw.ts";
import { deletedFilesQuietly } from "./x-withdraw-files.ts";

async function attempted(
  ports: Readonly<WithdrawPorts>,
  itemId: number,
  replyIds: ReadonlyArray<string>,
  now: number,
  holding: Readonly<TimedHolding>,
): Promise<Withdrawn> {
  const { db } = ports;
  const { copies, restoring, item, comments, stored, shown } = await replyWithdrawalRead(
    db,
    itemId,
  );
  if (restoring) return "held";
  const gone = new Set(replyIds);
  const dropped = stored.filter(({ id }) => gone.has(id));

  if (item === undefined || dropped.length === 0) return "withdrawn";

  const redigest = dropped.some(({ kept }) => kept)
    ? redigested(db, itemId, { generation: item.generation, comments })
    : null;
  const kept = stored.flatMap(({ id, kept: isKept, body }) =>
    isKept && !gone.has(id) && body !== null ? [body] : [],
  );
  const drop = repliesWithdrawn(db, itemId, {
    gone: replyIds,
    keptBodies: redigest === null ? kept : [],
    olderThreads: redigest !== null,
    shown,
  });
  const part = {
    address: spellingOf(item),
    revision: item.revision,
    dropped: written(drop.writes),
    dependents:
      redigest === null
        ? replyCopiesWithdrawn(db, itemId, replyIds, now)
        : dependentsWithdrawn(db, itemId, now),
    redigest,
    counted: { removed: repliesStored(db, itemId, replyIds), refreshed: 0 },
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
