import { enqueueRows } from "../../../core/kernel/job-rows.ts";
import type { Holding } from "./x-check-state.ts";
import { withdrawnPost } from "./x-check-withdraw.ts";
import type { WithdrawPorts } from "./x-check-withdraw.ts";
import { passageReads, passageWrites } from "./x-passage-writes.ts";
import { passageCut } from "./x-passage.ts";
import { onceUnmoved, redigestWrites, storedState, unmoved } from "./x-redigest.ts";
import { batchedUnlessHeld } from "./x-reply-withdraw.ts";
import type { Withdrawn } from "./x-reply-withdraw.ts";
import { deletedFilesQuietly } from "./x-withdraw-files.ts";

async function attempted(
  ports: Readonly<WithdrawPorts>,
  itemId: number,
  ids: Readonly<ReadonlySet<string>>,
  now: number,
  holding: Readonly<Holding>,
): Promise<Withdrawn> {
  const { db } = ports;
  const [[item], posts, held, files, headers, commenters] = await db.batch([
    storedState(db, itemId),
    ...passageReads(db, itemId),
  ] as const);
  const gone = new Set(
    posts.filter(({ id, role }) => role !== "post" && ids.has(id)).map(({ id }) => id),
  );

  if (item === undefined || gone.size === 0) return "withdrawn";

  const cut = item.postText === null ? null : passageCut(item.postText, posts, gone);

  if (item.postText === null || cut === null) {
    return withdrawnPost(ports, itemId, "refresh", now, holding);
  }

  const passage = passageWrites(db, itemId, item.postText, cut, {
    posts,
    held,
    files,
    headers,
    commenters,
  });
  const redigest = redigestWrites(db, itemId, {
    generation: item.generation,
    now,
    postText: passage.text,
  });
  const head = [unmoved(db, itemId, item.revision), ...passage.writes];
  const written = await batchedUnlessHeld(db, [...head, ...redigest.writes], holding, {
    removed: cut.removed.length,
    refreshed: 0,
  });

  if (written === "held") return "held";

  await enqueueRows(ports, redigest.opened(written.slice(head.length)));
  await deletedFilesQuietly(ports, itemId, passage.keys);

  return "withdrawn";
}

export function withdrawnPassages(
  ports: Readonly<WithdrawPorts>,
  itemId: number,
  ids: ReadonlyArray<string>,
  now: number,
  holding: Readonly<Holding>,
): Promise<Withdrawn> {
  const gone = new Set(ids);

  return onceUnmoved(() => attempted(ports, itemId, gone, now, holding));
}
