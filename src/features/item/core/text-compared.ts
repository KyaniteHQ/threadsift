import { eq, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import { withoutImageAttempts } from "../../../core/contract/file-keys.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { githubRepos, items } from "../../../core/kernel/schema.ts";
import { postTextOf as storedTextOf } from "../../thread/core/post-text.ts";
import type { StoredThread } from "../../thread/core/stored-thread.ts";
import { digestReusableAt, newestCaptureHolds } from "../../thread/core/thread-read.ts";

export type Fresh = Readonly<{
  postText: string | null;
  thread: Readonly<Pick<StoredThread, "nodes" | "linkedUrl">> | null;
  description: string | null;
}>;

export type Compared = Readonly<{ at: null } | { at: number; same: boolean; digestKept: boolean }>;

export const NOT_STORED: Compared = { at: null };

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
): Promise<Compared> {
  const [item, sameThread, digestAt] = await Promise.all([
    currentItem(ports.db, itemId),
    newestCaptureHolds(ports.db, itemId, fresh.thread),
    digestReusableAt(ports.db, itemId, fresh.thread),
  ]);

  if (item === undefined) return NOT_STORED;

  const storedText = await storedTextOf(ports.files, itemId, item);
  const sameText = stableText(storedText, itemId) === stableText(fresh.postText, itemId);

  return {
    at: item.generation,
    same: item.generation > 0 && sameText && sameThread && item.description === fresh.description,
    digestKept: sameText && digestAt === item.generation,
  };
}

export function isReplaced(read: Compared): boolean {
  return read.at === null || !read.same;
}

export function comparedHolds(item: Readonly<SQLWrapper>, read: Compared): SQL {
  return read.at === null
    ? sql`not exists (select 1 from ${items} where ${item})`
    : sql`exists (select 1 from ${items} where ${item} and ${items.generation} = ${read.at})`;
}
