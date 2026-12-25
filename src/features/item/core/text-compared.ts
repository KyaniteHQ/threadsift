import { eq, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { withoutImageAttempts } from "../../../core/kernel/markdown-images.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { githubRepos, items } from "../../../core/schema/schema.ts";
import type { StoredThread } from "../../source/core/stored-thread.ts";
import { HOLDS_CONTENT } from "./holds-content.ts";
import { POST_TEXT_FILE, postTextOf as storedTextOf } from "./post-text.ts";
import { captureCompared, captureReads } from "./thread-read.ts";

export type Fresh = Readonly<{
  postText: string | null;
  thread: Readonly<StoredThread> | null;
  description: string | null;
}>;

export type Compared = Readonly<
  { at: null } | { at: number; held: boolean; same: boolean; digestKept: boolean }
>;

export const NOT_STORED: Compared = { at: null };

function currentItem(db: Database, itemId: number) {
  return db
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
}

export function comparedReads(db: Database, itemId: number) {
  return [currentItem(db, itemId), ...captureReads(db, itemId)] as const;
}

type ReadsOf<Statements extends ReadonlyArray<PromiseLike<unknown>>> = {
  readonly [At in keyof Statements]: Awaited<Statements[At]>;
};

export type ComparedRows = ReadsOf<ReturnType<typeof comparedReads>>;

function stableText(text: string | null, itemId: number): string | null {
  return text === null ? null : withoutImageAttempts(text, itemId);
}

export async function compared(
  ports: Readonly<Pick<Ports, "db" | "files">>,
  itemId: number,
  fresh: Fresh,
): Promise<Compared> {
  return comparedOf(
    ports.files,
    itemId,
    await ports.db.batch(comparedReads(ports.db, itemId)),
    fresh,
  );
}

export async function comparedOf(
  files: Ports["files"],
  itemId: number,
  [[item], ...captures]: ComparedRows,
  fresh: Fresh,
): Promise<Compared> {
  if (item === undefined) return NOT_STORED;

  const storedText = await storedTextOf(files, itemId, item);
  const capture = captureCompared(captures, fresh.thread);
  const sameText = stableText(storedText, itemId) === stableText(fresh.postText, itemId);

  return {
    at: item.generation,
    held: item.held,
    same: item.generation > 0 && sameText && capture.same && item.description === fresh.description,
    digestKept: sameText && capture.digestAt === item.generation,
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
