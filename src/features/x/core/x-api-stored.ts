import type { XStoppedReadNote } from "../../../core/contract/x-read-note.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { suppliedOf, suppliedRead } from "../../../core/kernel/supplied-digest.ts";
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
  readonly supplied: number | null;
}

export const ANSWER_REFUSED: Concluded = concludedOfRefusal("api-answer-refused");

export async function storedOf(
  db: Database,
  itemId: number,
  reads: Readonly<XApiReads>,
  stopped: XStoppedReadNote | null,
): Promise<ApiRead | Concluded> {
  const value = threadOf(reads);

  if (value === null) return ANSWER_REFUSED;

  const supplied = suppliedOf(await suppliedRead(db, itemId));
  const picks = supplied?.digest.keptComments ?? [];
  const ranked = await readApiThread(db, itemId, reads.statusId, value, picks);

  if (ranked.kind === "refused") return ANSWER_REFUSED;

  const every = new Set(ranked.thread.replies.map(({ id }) => id));
  const parsed = parseJoinedXThread(joinedPost(ranked.thread, every, {}), reads.statusId, {
    xApiRead: true,
  });

  return parsed.kind === "thread"
    ? { status: "x-api", thread: parsed.thread, stopped, reads, supplied: supplied?.id ?? null }
    : ANSWER_REFUSED;
}
