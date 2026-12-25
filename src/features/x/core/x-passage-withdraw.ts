import { spellingOf } from "../../../core/contract/link-place.ts";
import { written } from "../../../core/library-hold/change.ts";
import { capturedFiles } from "../../../core/stored-files/item-file-objects.ts";
import { passageWithdrawalRead } from "../../item/core/withdrawal-read.ts";
import { withdrawnPost } from "./x-check-withdraw.ts";
import type { WithdrawPorts } from "./x-check-withdraw.ts";
import { dependentsWithdrawn } from "./x-derived-withdraw.ts";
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
  const leftOut = digested.filter(({ id }) => ids.has(id) && !gone.has(id)).length;
  if (item === undefined || gone.size + leftOut === 0) return "withdrawn";

  const passage = passageWrites(db, itemId, item.postText, gone, stored);

  if (passage === null) {
    const refresh = {
      kind: "refresh",
      revision: item.revision,
      address: spellingOf(item),
    } as const;

    return withdrawnPost(ports, itemId, refresh, now, holding);
  }

  const part = {
    address: spellingOf(item),
    revision: item.revision,
    dropped: written(passage.writes),
    dependents: dependentsWithdrawn(db, itemId, now),
    redigest: redigested(db, itemId, {
      generation: item.generation,
      comments,
      fetched: passage.fetched,
    }),
    counted: { removed: passage.removed + leftOut, refreshed: 0 },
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
