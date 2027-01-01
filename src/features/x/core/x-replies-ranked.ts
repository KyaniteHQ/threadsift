import {
  X_REPLIES_KEPT_MAX,
  X_REPLIES_LIKES_PERCENT,
  X_REPLIES_MIN,
} from "../../../core/contract/limits.ts";
import { NO_TEXT, withoutPlaceholder } from "../../../core/contract/x-images.ts";
import type {
  XReadReply,
  XReadThread,
  XReply,
  XThreadValue,
} from "../../../core/contract/x-wire.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { storedXReplies } from "../../item/core/stored-x-replies.ts";
import type { StoredXReplies } from "../../item/core/stored-x-replies.ts";
import { isByAuthor } from "../../source/core/thread-parse.ts";
import { authorPartsOf } from "./x-author-thread.ts";
import { hasPossibleParent, idOrder, order } from "./x-reply-order.ts";
import { parseXThreadValue, storedXThread } from "./x-thread.ts";

const PERCENT = 100;

function hasText({ text }: Readonly<XReadReply>): boolean {
  const trimmed = text.trim();

  return trimmed !== "" && trimmed !== NO_TEXT;
}

function clamped(value: number, floor: number, ceiling: number): number {
  return Math.min(Math.max(value, floor), ceiling);
}

function likesOf({ likes }: Readonly<XReadReply>): number {
  return likes ?? 0;
}

function moreImportant(first: Readonly<XReadReply>, second: Readonly<XReadReply>): number {
  return (
    order(likesOf(second), likesOf(first)) ||
    order(second.replies ?? 0, first.replies ?? 0) ||
    idOrder(first, second)
  );
}

function likesShareCount(ranked: ReadonlyArray<Readonly<XReadReply>>): number {
  const total = ranked.reduce((sum, reply) => sum + likesOf(reply), 0);
  let held = 0;

  for (const [count, reply] of ranked.entries()) {
    if (held * PERCENT >= total * X_REPLIES_LIKES_PERCENT) return count;

    held += likesOf(reply);
  }

  return ranked.length;
}

function withAncestors(
  topIds: ReadonlyArray<string>,
  byId: Readonly<ReadonlyMap<string, Readonly<XReadReply>>>,
): Set<string> {
  const kept = new Set<string>();

  for (const topId of topIds) {
    for (
      let at = byId.get(topId);
      at !== undefined && !kept.has(at.id);
      at = byId.get(at.parentId)
    ) {
      kept.add(at.id);
    }
  }

  return kept;
}

function withAnswers(
  kept: Readonly<ReadonlySet<string>>,
  answers: ReadonlyArray<Readonly<XReadReply>>,
): Set<string> {
  const withAnswered = new Set(kept);

  for (const { id, parentId } of answers) {
    if (withAnswered.has(parentId)) withAnswered.add(id);
  }

  return withAnswered;
}

function plainReply({
  id,
  parentId,
  author,
  authorId,
  text,
  postedAt,
  likes,
  images,
  displayName,
  profileImageUrl,
}: XReadReply): XReply {
  return {
    id,
    parentId,
    author,
    authorId,
    text,
    postedAt,
    likes,
    images,
    displayName,
    profileImageUrl,
  };
}

function keptIds(
  thread: Readonly<XReadThread>,
  parts: ReadonlyArray<string>,
  held: StoredXReplies,
  keptComments: ReadonlyArray<string>,
): Set<string> {
  const byId = new Map(thread.replies.map((reply) => [reply.id, reply]));
  const partIds = new Set(parts);
  const possible = thread.replies.filter((reply) => hasPossibleParent(reply, thread.post.id));
  const candidates = possible.filter((reply) => !partIds.has(reply.id) && hasText(reply));
  const ranked = candidates
    .filter((reply) => !isByAuthor(thread.post, reply))
    .toSorted(moreImportant);
  const answers = candidates.filter((reply) => isByAuthor(thread.post, reply)).toSorted(idOrder);

  const rankedIds = ranked.map(({ id }) => id);
  const picked = new Set([...keptComments, ...held.highlighted]);
  const pickedIds = candidates
    .filter(
      ({ id, parentId }) =>
        picked.has(id) ||
        (held.byAuthor.has(id) && parentId !== thread.post.id && !byId.has(parentId)),
    )
    .map(({ id }) => id);
  const keptFor = (count: number) =>
    withAnswers(
      withAncestors([...parts, ...pickedIds, ...rankedIds.slice(0, count)], byId),
      answers,
    );

  const storedIn = (kept: Readonly<ReadonlySet<string>>) =>
    possible.filter((reply) => kept.has(reply.id) && (partIds.has(reply.id) || hasText(reply)))
      .length;
  const fromOthersIn = (kept: Readonly<ReadonlySet<string>>) =>
    ranked.filter(({ id }) => kept.has(id)).length;
  const holdsHeld = (kept: Readonly<ReadonlySet<string>>) =>
    storedIn(kept) >= held.all && fromOthersIn(kept) >= held.others;

  let count = Math.min(
    ranked.length,
    clamped(likesShareCount(ranked), X_REPLIES_MIN, X_REPLIES_KEPT_MAX),
  );

  while (count < ranked.length && !holdsHeld(keptFor(count))) count += 1;

  return keptFor(count);
}

function rankedThread(
  read: Readonly<XReadThread>,
  held: StoredXReplies,
  keptComments: ReadonlyArray<string>,
): XThreadValue {
  const thread = { ...read, highlighted: held.highlighted };
  const parts = authorPartsOf(thread).map(({ id }) => id);
  const partIds = new Set(parts);
  const kept = keptIds(thread, parts, held, keptComments);
  const leftOut = thread.replies.length - kept.size;
  const post = withoutPlaceholder(thread.post);

  return {
    ...(leftOut > 0 ? { leftOut } : null),
    highlighted: held.highlighted,
    post: { ...post, quoted: post.quoted.map((quoted) => withoutPlaceholder(quoted)) },
    replies: thread.replies
      .filter(({ id }) => kept.has(id))
      .map((reply) =>
        plainReply(partIds.has(reply.id) ? withoutPlaceholder(reply) : { ...reply, images: [] }),
      ),
  };
}

export function chosenThread(
  held: StoredXReplies,
  statusId: string,
  thread: Readonly<XReadThread>,
  keptComments: ReadonlyArray<string>,
): ReturnType<typeof storedXThread> {
  const parsed = parseXThreadValue(thread, statusId);

  return parsed.kind === "refused"
    ? parsed
    : { kind: "thread", thread: rankedThread(thread, held, keptComments) };
}

export async function readFetchedThread(
  db: Database,
  itemId: number,
  statusId: string,
  thread: Readonly<XReadThread>,
  keptComments: ReadonlyArray<string>,
): Promise<ReturnType<typeof storedXThread>> {
  const held = await storedXReplies(db, itemId);
  const chosen = chosenThread(held, statusId, thread, keptComments);

  if (chosen.kind === "refused") return chosen;

  const { highlighted: chosenWith, ...rest } = chosen.thread;

  return storedXThread({ ...rest, chosenWith });
}
