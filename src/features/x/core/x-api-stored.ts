import type { XStoppedReadNote } from "../../../core/contract/x-read-note.ts";
import type { XReadThread } from "../../../core/contract/x-wire.ts";
import { suppliedDigestOf } from "../../../core/digest-state/supplied-digest.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { storedPlacesOf } from "../../item/core/stored-x-replies.ts";
import type { Concluded } from "../../source/core/details.ts";
import type { StoredThread } from "../../source/core/stored-thread.ts";
import { concludedOfRefusal } from "./x-api-answer.ts";
import { authorPostsMissing, threadOf } from "./x-api-map.ts";
import type { XApiReads } from "./x-api-map.ts";
import { acrossGaps, postsBelowGaps } from "./x-author-thread.ts";
import { joinedPost } from "./x-joined-post.ts";
import { readApiThread } from "./x-replies-ranked.ts";
import { parseJoinedXThread } from "./x-thread.ts";

export interface ApiRead {
  readonly status: "x-api";
  readonly thread: StoredThread;
  readonly stopped: XStoppedReadNote | null;
  readonly reads: Readonly<XApiReads>;
  readonly supplied: number | null;
  readonly missesFollowUps: boolean;
}

export const ANSWER_REFUSED: Concluded = concludedOfRefusal("api-answer-refused");

async function joinedAcrossGaps(
  db: Database,
  itemId: number,
  thread: Readonly<XReadThread>,
  picks: ReadonlyArray<string>,
) {
  const belowGaps = postsBelowGaps(thread);

  if (belowGaps.length === 0) return { thread, gaps: 0 };

  const { followUps, comments } = await storedPlacesOf(
    db,
    itemId,
    belowGaps.map(({ id }) => id),
  );

  return acrossGaps(thread, belowGaps, {
    followUps,
    comments: new Set([...comments, ...picks]),
  });
}

export async function storedOf(
  db: Database,
  itemId: number,
  reads: Readonly<XApiReads>,
  stopped: XStoppedReadNote | null,
): Promise<ApiRead | Concluded> {
  const value = threadOf(reads);

  if (value === null) return ANSWER_REFUSED;

  const supplied = await suppliedDigestOf(db, itemId);
  const picks = supplied?.digest.keptComments ?? [];
  const cut = authorPostsMissing(reads, stopped !== null);
  const { thread, gaps } = cut
    ? { thread: value, gaps: 0 }
    : await joinedAcrossGaps(db, itemId, value, picks);
  const ranked = await readApiThread(db, itemId, reads.statusId, thread, picks);

  if (ranked.kind === "refused") return ANSWER_REFUSED;

  const every = new Set(ranked.thread.replies.map(({ id }) => id));
  const joined = joinedPost(ranked.thread, every, {}, gaps);
  const parsed = parseJoinedXThread(joined, reads.statusId);

  if (parsed.kind === "refused") return ANSWER_REFUSED;

  const followUps = joined.posts.filter(({ role }) => role === "follow-up").length;

  return {
    status: "x-api",
    thread: parsed.thread,
    stopped,
    reads,
    supplied: supplied?.id ?? null,
    missesFollowUps: cut || followUps < joined.authorParts,
  };
}
