import { eq, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { HOLDS_CONTENT } from "../../../core/kernel/holds-content.ts";
import { withoutImageAttempts } from "../../../core/kernel/markdown-images.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { githubRepos, items } from "../../../core/kernel/schema.ts";
import { POST_TEXT_FILE, postTextOf as storedTextOf } from "../../thread/core/post-text.ts";
import type { StoredThread } from "../../thread/core/stored-thread.ts";
import { digestReusableAt, newestCaptureHolds } from "../../thread/core/thread-read.ts";

export type Fresh = Readonly<{
  postText: string | null;
  thread: Readonly<StoredThread> | null;
  description: string | null;
}>;

export type Compared = Readonly<
  { at: null } | { at: number; held: boolean; same: boolean; digestKept: boolean }
>;

export const NOT_STORED: Compared = { at: null };

async function currentItem(db: Database, itemId: number) {
  const [item] = await db
    .select({
      generation: items.generation,
      held: sql<boolean>`${HOLDS_CONTENT}`.mapWith(Boolean),
      postText: items.postText,
      ...POST_TEXT_FILE,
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
  const item = await currentItem(ports.db, itemId);

  if (item === undefined) return NOT_STORED;

  const [storedText, sameThread, digestAt] = await Promise.all([
    storedTextOf(ports.files, itemId, item),
    newestCaptureHolds(ports.db, itemId, fresh.thread),
    digestReusableAt(ports.db, itemId, fresh.thread),
  ]);
  const sameText = stableText(storedText, itemId) === stableText(fresh.postText, itemId);

  return {
    at: item.generation,
    held: item.held,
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
