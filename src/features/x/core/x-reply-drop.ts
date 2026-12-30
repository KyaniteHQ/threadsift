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
import { repeatsRemoved } from "./x-reply-repeat.ts";
import type { Withdrawn } from "./x-reply-withdraw.ts";
import { deletedFilesQuietly } from "./x-withdraw-files.ts";

interface Gone {
  readonly ids: ReadonlyArray<string>;
  readonly counted: ReadonlyArray<string>;
}

async function attempted(
  ports: Readonly<WithdrawPorts>,
  itemId: number,
  { ids: replyIds, counted }: Readonly<Gone>,
  now: number,
  holding: Readonly<TimedHolding>,
): Promise<Withdrawn> {
  const { db } = ports;
  const { copies, restoring, item, comments, stored, digests, supplied, shown } =
    await replyWithdrawalRead(db, itemId);
  if (restoring) return "held";
  const gone = new Set(replyIds);
  const dropped = stored.filter(({ id }) => gone.has(id));

  const marked = comments.held.flatMap(({ commentId, prefix, exact, suffix }) =>
    commentId !== null && gone.has(commentId) ? [`${prefix}${exact}${suffix}`] : [],
  );

  if (item === undefined || dropped.length + marked.length === 0) return "withdrawn";

  const digested =
    dropped.some(({ kept }) => kept) ||
    supplied.some((id) => gone.has(id)) ||
    repeatsRemoved(digests, {
      goneIds: gone,
      gone: [...dropped.flatMap(({ body }) => body ?? []), ...marked],
      staying: [
        item.postText ?? "",
        ...stored.flatMap(({ id, body }) => (gone.has(id) ? [] : (body ?? []))),
      ],
    });

  const redigest = digested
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
    counted: {
      removed: repliesStored(db, itemId, replyIds, [
        ...counted,
        ...shown.posts.map(({ id }) => id),
      ]),
      refreshed: 0,
    },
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
  gone: Readonly<Gone>,
  now: number,
  holding: Readonly<TimedHolding>,
): Promise<Withdrawn> {
  return onceUnmoved(ports.db, holding, () => attempted(ports, itemId, gone, now, holding));
}
