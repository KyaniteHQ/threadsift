import { spellingOf } from "../../../core/contract/link-place.ts";
import { written } from "../../../core/library-hold/change.ts";
import { capturedFiles } from "../../../core/stored-files/item-file-objects.ts";
import { passageWithdrawalRead } from "../../item/core/withdrawal-read.ts";
import { withdrawnPost } from "./x-check-withdraw.ts";
import type { WithdrawPorts } from "./x-check-withdraw.ts";
import { dependentsWithdrawn, replyCopiesWithdrawn } from "./x-derived-withdraw.ts";
import type { TimedHolding } from "./x-part-withdraw.ts";
import { onceUnmoved, partWithdrawn } from "./x-part-withdraw.ts";
import { passageWrites } from "./x-passage-writes.ts";
import { redigested } from "./x-redigest.ts";
import type { Withdrawn } from "./x-reply-withdraw.ts";
import { deletedFilesQuietly } from "./x-withdraw-files.ts";

async function attempted(
  ports: Readonly<WithdrawPorts>,
  itemId: number,
  ids: Readonly<ReadonlySet<string>>,
  now: number,
  holding: Readonly<TimedHolding>,
): Promise<Withdrawn> {
  const { db } = ports;
  const { copies, restoring, item, comments, stored, digested } = await passageWithdrawalRead(
    db,
    itemId,
  );
  if (restoring) return "held";
  const gone = new Set(
    stored.posts.filter(({ id, role }) => role !== "post" && ids.has(id)).map(({ id }) => id),
  );
  const omitted = digested.filter(({ id }) => ids.has(id) && !gone.has(id));
  const leftOut = omitted.map(({ id }) => id);
  if (item === undefined || gone.size + leftOut.length === 0) return "withdrawn";

  const passage = passageWrites(db, itemId, item.postText, { gone, leftOut }, stored);

  if (passage === null) {
    const refresh = {
      kind: "refresh",
      revision: item.revision,
      address: spellingOf(item),
    } as const;

    return withdrawnPost(ports, itemId, refresh, now, holding);
  }

  const digestStays = gone.size === 0 && omitted.every(({ older }) => !older);
  const part = {
    address: spellingOf(item),
    revision: item.revision,
    dropped: written(passage.writes),
    dependents: digestStays
      ? replyCopiesWithdrawn(db, itemId, leftOut, now)
      : dependentsWithdrawn(db, itemId, now),
    redigest: digestStays
      ? null
      : redigested(db, itemId, {
          generation: item.generation,
          comments,
          fetched: passage.fetched,
        }),
    counted: { removed: passage.removed + leftOut.length, refreshed: 0 },
  };
  const withdrawn = await partWithdrawn(ports, itemId, part, { now, holding });

  if (withdrawn === "withdrawn") {
    await deletedFilesQuietly(ports, itemId, capturedFiles(passage.keys, copies));
  }

  return withdrawn;
}

export function withdrawnPassages(
  ports: Readonly<WithdrawPorts>,
  itemId: number,
  ids: ReadonlyArray<string>,
  now: number,
  holding: Readonly<TimedHolding>,
): Promise<Withdrawn> {
  const gone = new Set(ids);

  return onceUnmoved(ports.db, holding, () => attempted(ports, itemId, gone, now, holding));
}
