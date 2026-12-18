import { eq } from "drizzle-orm";

import { withoutImageAttempts } from "../../../core/contract/file-keys.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { githubRepos, items } from "../../../core/kernel/schema.ts";
import { postTextOf as storedTextOf } from "../../thread/core/post-text.ts";
import type { StoredThread } from "../../thread/core/stored-thread.ts";
import { digestReusableAt, newestCaptureHolds } from "../../thread/core/thread-read.ts";
import type { FetchedContent } from "./item-publish.ts";

export type Fresh = Readonly<{
  postText: string | null;
  thread: Readonly<Pick<StoredThread, "nodes" | "linkedUrl">> | null;
  description: string | null;
}>;

export const NOT_COMPARED = { unchangedAt: null, sameTextAt: null } as const;

export async function currentItem(db: Database, itemId: number) {
  const [item] = await db
    .select({
      title: items.title,
      generation: items.generation,
      postText: items.postText,
      postTextKey: items.postTextKey,
      description: githubRepos.description,
    })
    .from(items)
    .leftJoin(githubRepos, eq(githubRepos.itemId, items.id))
    .where(eq(items.id, itemId));

  return item;
}

function stableText(text: string | null, itemId: number): string | null {
  return text === null ? null : withoutImageAttempts(text, itemId);
}

export async function compared(
  ports: Readonly<Pick<Ports, "db" | "files">>,
  itemId: number,
  fresh: Fresh,
): Promise<Readonly<Pick<FetchedContent, "unchangedAt" | "sameTextAt">>> {
  const [item, sameThread, digestAt] = await Promise.all([
    currentItem(ports.db, itemId),
    newestCaptureHolds(ports.db, itemId, fresh.thread),
    digestReusableAt(ports.db, itemId, fresh.thread),
  ]);

  if (item === undefined) return NOT_COMPARED;

  const storedText = await storedTextOf(ports.files, itemId, item);
  const sameText = stableText(storedText, itemId) === stableText(fresh.postText, itemId);
  const sameRead = sameText && sameThread && item.description === fresh.description;

  return {
    unchangedAt: sameText ? digestAt : null,
    sameTextAt: sameRead ? item.generation : null,
  };
}
