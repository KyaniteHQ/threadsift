import { and, eq, sql } from "drizzle-orm";

import { utf8Length } from "../../../core/contract/encoding.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { items, threadComments } from "../../../core/schema/schema.ts";
import { POST_TEXT_FILE, readPostTextWithin } from "./post-text.ts";
import { readGeneration } from "./thread-generation.ts";
import { commentReadable } from "./thread-store.ts";

export type ShownPostText =
  | { readonly kind: "no-item" }
  | { readonly kind: "text"; readonly text: string | null }
  | { readonly kind: "withheld" };

export async function shownPostText(
  { db, files }: Readonly<Pick<Ports, "db" | "files">>,
  itemId: number,
  limit: number,
): Promise<ShownPostText> {
  const [item] = await db
    .select({ postText: items.postText, ...POST_TEXT_FILE })
    .from(items)
    .where(eq(items.id, itemId));

  if (item === undefined) return { kind: "no-item" };

  if (item.postTextKey === null) {
    return utf8Length(item.postText ?? "") > limit
      ? { kind: "withheld" }
      : { kind: "text", text: item.postText };
  }

  const read = await readPostTextWithin(files, itemId, item.postTextKey, limit, item.textLocation);

  return read.kind === "text" ? { kind: "text", text: read.text } : { kind: "withheld" };
}

export async function shownComments(db: Database, itemId: number, ids: ReadonlyArray<string>) {
  const [thread] = await db
    .select({ generation: readGeneration(items.id) })
    .from(items)
    .where(eq(items.id, itemId));

  const generation = thread?.generation ?? null;

  if (generation === null) return [];

  return db
    .select({
      id: threadComments.id,
      body: sql<string | null>`case when ${commentReadable()} then ${threadComments.body} end`,
    })
    .from(threadComments)
    .where(
      and(
        eq(threadComments.itemId, itemId),
        eq(threadComments.generation, generation),
        among(threadComments.id, ids),
      ),
    );
}
