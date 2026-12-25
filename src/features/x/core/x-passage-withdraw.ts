import { eq } from "drizzle-orm";

import { spellingOf } from "../../../core/contract/link-place.ts";
import { written } from "../../../core/library-hold/change.ts";
import { digestXPosts } from "../../../core/schema/schema.ts";
import { copiesOf, capturedFiles } from "../../../core/stored-files/item-file-objects.ts";
import { authorsShownReads } from "../../item/core/content-withdraw.ts";
import { redigestedItemReads } from "../../item/core/item-withdrawal.ts";
import { withdrawnPost } from "./x-check-withdraw.ts";
import type { WithdrawPorts } from "./x-check-withdraw.ts";
import { dependentsWithdrawn } from "./x-derived-withdraw.ts";
import type { TimedHolding } from "./x-part-withdraw.ts";
import { onceUnmoved, partWithdrawn, storedState } from "./x-part-withdraw.ts";
import { passageReads, passageWrites } from "./x-passage-writes.ts";
import { redigested } from "./x-redigest.ts";
import type { Withdrawn } from "./x-reply-withdraw.ts";
import { deletedFilesQuietly } from "./x-withdraw-files.ts";

async function snapshot(db: WithdrawPorts["db"], itemId: number) {
  const [
    copies,
    hold,
    [item],
    marked,
    staying,
    posts,
    held,
    files,
    authors,
    authored,
    replies,
    digested,
  ] = await db.batch([
    copiesOf(db, itemId),
    ...storedState(db, itemId),
    ...redigestedItemReads(db, itemId),
    ...passageReads(db, itemId),
    ...authorsShownReads(db, itemId),
    db.select({ id: digestXPosts.id }).from(digestXPosts).where(eq(digestXPosts.itemId, itemId)),
  ] as const);

  return {
    copies,
    hold,
    item,
    marked,
    staying,
    posts,
    held,
    files,
    digested,
    shown: { authors, posts: authored, replies },
  };
}

async function attempted(
  ports: Readonly<WithdrawPorts>,
  itemId: number,
  ids: Readonly<ReadonlySet<string>>,
  now: number,
  holding: Readonly<TimedHolding>,
): Promise<Withdrawn> {
  const { db } = ports;
  const { copies, hold, item, marked, staying, posts, shown, held, files, digested } =
    await snapshot(db, itemId);
  if (hold.length > 0) return "held";
  const gone = new Set(
    posts.filter(({ id, role }) => role !== "post" && ids.has(id)).map(({ id }) => id),
  );
  const leftOut = digested.filter(({ id }) => ids.has(id) && !gone.has(id)).length;
  if (item === undefined || gone.size + leftOut === 0) return "withdrawn";

  const passage = passageWrites(db, itemId, item.postText, gone, {
    posts,
    held,
    files,
    shown,
  });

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
      comments: { held: marked, staying },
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
