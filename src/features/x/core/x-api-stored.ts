import { eq } from "drizzle-orm";

import type { XStoppedReadNote } from "../../../core/contract/x-read-note.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { readStoredDigest } from "../../../core/kernel/digest-stored.ts";
import { items } from "../../../core/kernel/schema.ts";
import type { Concluded } from "../../media/core/details.ts";
import type { StoredThread } from "../../thread/core/stored-thread.ts";
import { concludedOfRefusal } from "./x-api-answer.ts";
import { threadOf } from "./x-api-map.ts";
import type { XApiReads } from "./x-api-map.ts";
import { joinedPost } from "./x-joined-post.ts";
import { readApiThread } from "./x-replies-ranked.ts";
import { parseJoinedXThread } from "./x-thread.ts";

export interface ApiRead {
  readonly status: "x-api";
  readonly thread: StoredThread;
  readonly stopped: XStoppedReadNote | null;
  readonly reads: Readonly<XApiReads>;
  readonly pending: string | null;
}

export const ANSWER_REFUSED: Concluded = concludedOfRefusal("api-answer-refused");

async function pendingDigestOf(db: Database, itemId: number): Promise<string | null> {
  const [item] = await db
    .select({ pending: items.pendingDigest })
    .from(items)
    .where(eq(items.id, itemId));

  return item?.pending ?? null;
}

function pickedComments(pending: string | null): ReadonlyArray<string> {
  const read = pending === null ? null : readStoredDigest(pending);

  return read?.kind === "readable" ? (read.digest.keptComments ?? []) : [];
}

export async function storedOf(
  db: Database,
  itemId: number,
  reads: Readonly<XApiReads>,
  stopped: XStoppedReadNote | null,
): Promise<ApiRead | Concluded> {
  const value = threadOf(reads);

  if (value === null) return ANSWER_REFUSED;

  const pending = await pendingDigestOf(db, itemId);
  const ranked = await readApiThread(db, itemId, reads.statusId, value, pickedComments(pending));

  if (ranked.kind === "refused") return ANSWER_REFUSED;

  const every = new Set(ranked.thread.replies.map(({ id }) => id));
  const parsed = parseJoinedXThread(joinedPost(ranked.thread, every, {}), reads.statusId, {
    xApiRead: true,
  });

  return parsed.kind === "thread"
    ? { status: "x-api", thread: parsed.thread, stopped, reads, pending }
    : ANSWER_REFUSED;
}
