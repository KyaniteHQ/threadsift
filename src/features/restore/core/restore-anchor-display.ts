import { and, eq, sql } from "drizzle-orm";

import { utf8Length } from "../../../core/contract/encoding.ts";
import { RESTORE_ANCHOR_BYTES } from "../../../core/contract/restore-contract.ts";
import type { JobPorts } from "../../../core/kernel/job-outcome.ts";
import { items, threadComments } from "../../../core/kernel/schema.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { commentIdsOf } from "../../item/core/highlight-publish.ts";
import type { AnchorSnapshot } from "../../item/core/highlight-publish.ts";
import { POST_TEXT_FILE, readPostTextWithin } from "../../thread/core/post-text.ts";
import { readGeneration } from "../../thread/core/thread-generation.ts";
import { commentReadable } from "../../thread/core/thread-store.ts";

export type Note = (kept: number, read: number) => void;

type Display = Readonly<{
  post?: string | null;
  comments?: ReadonlyArray<Readonly<{ id: string; body: string | null }>>;
}>;

export async function postDisplay(
  { db, files }: Readonly<Pick<JobPorts, "db" | "files">>,
  snapshot: Readonly<AnchorSnapshot>,
  note: Note,
): Promise<Display> {
  const wanting = snapshot.highlights.filter(({ commentId }) => commentId === null).length;

  if (wanting === 0 || snapshot.itemId === null) return {};

  const [item] = await db
    .select({ postText: items.postText, ...POST_TEXT_FILE })
    .from(items)
    .where(eq(items.id, snapshot.itemId));

  if (item === undefined) return {};

  if (item.postTextKey === null) {
    const size = utf8Length(item.postText ?? "");

    if (size > RESTORE_ANCHOR_BYTES) {
      note(wanting, 0);

      return {};
    }

    note(0, size);

    return { post: item.postText };
  }

  const read = await readPostTextWithin(
    files,
    snapshot.itemId,
    item.postTextKey,
    RESTORE_ANCHOR_BYTES,
    item.textLocation,
  );

  if (read.kind === "text") {
    note(0, utf8Length(read.text));

    return { post: read.text };
  }

  note(wanting, 0);

  return {};
}

export async function commentDisplay(
  { db }: Readonly<Pick<JobPorts, "db">>,
  snapshot: Readonly<AnchorSnapshot>,
  note: Note,
): Promise<Display> {
  const ids = commentIdsOf(snapshot);

  if (ids.length === 0 || snapshot.itemId === null) return {};

  const [thread] = await db
    .select({ generation: readGeneration(items.id) })
    .from(items)
    .where(eq(items.id, snapshot.itemId));

  const generation = thread?.generation ?? null;

  if (generation === null) return { comments: [] };

  const comments = await db
    .select({
      id: threadComments.id,
      body: sql<string | null>`case when ${commentReadable()} then ${threadComments.body} end`,
    })
    .from(threadComments)
    .where(
      and(
        eq(threadComments.itemId, snapshot.itemId),
        eq(threadComments.generation, generation),
        among(threadComments.id, ids),
      ),
    );

  const size = comments.reduce((sum, { body }) => sum + utf8Length(body ?? ""), 0);

  if (comments.some(({ body }) => utf8Length(body ?? "") > RESTORE_ANCHOR_BYTES)) {
    note(snapshot.highlights.filter(({ commentId }) => commentId !== null).length, 0);

    return {};
  }

  note(0, size);

  return { comments };
}
