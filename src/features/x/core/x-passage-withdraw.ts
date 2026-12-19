import { eq } from "drizzle-orm";

import { digestXPosts } from "../../../core/kernel/schema.ts";
import { authorReads } from "./x-author-withdraw.ts";
import type { Holding } from "./x-check-state.ts";
import { withdrawnPost } from "./x-check-withdraw.ts";
import type { WithdrawPorts } from "./x-check-withdraw.ts";
import { onceUnmoved, partWithdrawn, storedState } from "./x-part-withdraw.ts";
import { passageReads, passageWrites } from "./x-passage-writes.ts";
import { redigestReads, redigestWrites } from "./x-redigest.ts";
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
  const [[item], marked, staying, posts, held, files, authors, authored, replies, digested] =
    await db.batch([
      storedState(db, itemId),
      ...redigestReads(db, itemId),
      ...passageReads(db, itemId),
      ...authorReads(db, itemId),
      db.select({ id: digestXPosts.id }).from(digestXPosts).where(eq(digestXPosts.itemId, itemId)),
    ] as const);
  const gone = new Set(
    posts.filter(({ id, role }) => role !== "post" && ids.has(id)).map(({ id }) => id),
  );
  const leftOut = digested.filter(({ id }) => ids.has(id) && !gone.has(id)).length;

  if (item === undefined || gone.size + leftOut === 0) return "withdrawn";

  const passage = passageWrites(db, itemId, item.postText, gone, {
    posts,
    held,
    files,
    shown: { authors, posts: authored, replies },
  });

  if (passage === null) return withdrawnPost(ports, itemId, "refresh", now, holding);

  const part = {
    revision: item.revision,
    writes: passage.writes,
    redigest: redigestWrites(db, itemId, {
      generation: item.generation,
      now,
      comments: { held: marked, staying },
      fetched: passage.fetched,
    }),
    counted: { removed: passage.removed + leftOut, refreshed: 0 },
  };
  const withdrawn = await partWithdrawn(ports, itemId, part, { now, holding });

  if (withdrawn === "withdrawn") await deletedFilesQuietly(ports, itemId, passage.keys);

  return withdrawn;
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
