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
import { isByAuthor } from "../../thread/core/thread-parse.ts";
import { storedReplyCount } from "../../thread/core/thread-store.ts";
import { authorPartsOf } from "./x-author-thread.ts";
import { hasPossibleParent, order } from "./x-reply-order.ts";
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
    order(BigInt(first.id), BigInt(second.id))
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

interface Held {
  readonly all: number;
  readonly others: number;
}

function keptIds(
  thread: Readonly<XReadThread>,
  parts: ReadonlyArray<string>,
  held: Readonly<Held>,
  keptComments: ReadonlyArray<string>,
): Set<string> {
  const byId = new Map(thread.replies.map((reply) => [reply.id, reply]));
  const partIds = new Set(parts);
  const possible = thread.replies.filter((reply) => hasPossibleParent(reply, thread.post.id));
  const candidates = possible.filter((reply) => !partIds.has(reply.id) && hasText(reply));
  const ranked = candidates
    .filter((reply) => !isByAuthor(thread.post, reply))
    .toSorted(moreImportant);
  const answers = candidates
    .filter((reply) => isByAuthor(thread.post, reply))
    .toSorted((first, second) => order(BigInt(first.id), BigInt(second.id)));

  const rankedIds = ranked.map(({ id }) => id);
  const picked = new Set(keptComments);
  const digestIds = candidates.map(({ id }) => id).filter((id) => picked.has(id));
  const keptFor = (count: number) =>
    withAnswers(
      withAncestors([...parts, ...digestIds, ...rankedIds.slice(0, count)], byId),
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
  thread: Readonly<XReadThread>,
  held: Readonly<Held>,
  keptComments: ReadonlyArray<string>,
): XThreadValue {
  const parts = authorPartsOf(thread).map(({ id }) => id);
  const partIds = new Set(parts);
  const kept = keptIds(thread, parts, held, keptComments);
  const leftOut = thread.replies.length - kept.size;
  const post = withoutPlaceholder(thread.post);

  return {
    ...(leftOut > 0 ? { leftOut } : null),
    post: { ...post, quoted: post.quoted.map((quoted) => withoutPlaceholder(quoted)) },
    replies: thread.replies
      .filter(({ id }) => kept.has(id))
      .map((reply) =>
        plainReply(partIds.has(reply.id) ? withoutPlaceholder(reply) : { ...reply, images: [] }),
      ),
  };
}

export async function readApiThread(
  db: Database,
  itemId: number,
  statusId: string,
  thread: Readonly<XReadThread>,
  keptComments: ReadonlyArray<string>,
): Promise<ReturnType<typeof storedXThread>> {
  const parsed = parseXThreadValue(thread, statusId);

  if (parsed.kind === "refused") return parsed;

  const [all, others] = await Promise.all([
    storedReplyCount(db, itemId, "all"),
    storedReplyCount(db, itemId, "others"),
  ]);

  return { kind: "thread", thread: rankedThread(thread, { all, others }, keptComments) };
}

export async function readFetchedThread(
  db: Database,
  itemId: number,
  statusId: string,
  thread: Readonly<XReadThread>,
  keptComments: ReadonlyArray<string>,
): Promise<ReturnType<typeof storedXThread>> {
  const selected = await readApiThread(db, itemId, statusId, thread, keptComments);

  return selected.kind === "refused" ? selected : storedXThread(selected.thread);
}
