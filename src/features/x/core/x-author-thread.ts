import { withImages } from "../../../core/contract/x-images.ts";
import { PART_SEPARATOR } from "../../../core/contract/x-quote-block.ts";
import type {
  XPost,
  XReadReply,
  XReadThread,
  XReply,
  XThreadValue,
} from "../../../core/contract/x-wire.ts";
import { closedBlocks } from "../../../core/kernel/closed-blocks.ts";
import type { PlacedXPost } from "../../source/core/stored-thread.ts";
import { isByAuthor } from "../../source/core/thread-parse.ts";
import { partBytes, roomAfter } from "./x-inline-room.ts";
import { hasPossibleParent, idOrder } from "./x-reply-order.ts";

export const NOT_SAVED_NOTE = "Author follow-up posts that X did not confirm were not saved.";

type RepliesById = Readonly<ReadonlyMap<string, Readonly<XReply>>>;

type Ids = Readonly<ReadonlySet<string>>;

interface JoinedAuthorThread {
  readonly thread: XThreadValue;
  readonly followUps: ReadonlyArray<PlacedXPost>;
  readonly authorParts: number;
}

function survivingParent(
  reply: Readonly<XReply>,
  byId: RepliesById,
  kept: Ids,
  postId: string,
): string {
  const seen = new Set<string>();

  for (
    let parent = reply.parentId;
    !seen.has(parent);
    parent = byId.get(parent)?.parentId ?? postId
  ) {
    if (!byId.has(parent) || kept.has(parent)) return parent;

    seen.add(parent);
  }

  return postId;
}

function withParent(reply: Readonly<XReply>, parentId: string): XReply {
  return { ...reply, parentId };
}

function partParent(
  reply: Readonly<XReply>,
  byId: RepliesById,
  kept: Ids,
  post: Readonly<XThreadValue["post"]>,
): string | null {
  const seen = new Set<string>();

  for (let id = reply.parentId; id !== post.id;) {
    if (kept.has(id)) return id;

    const parent = byId.get(id);

    if (parent === undefined || !isByAuthor(post, parent) || seen.has(id)) {
      return null;
    }

    seen.add(id);
    id = parent.parentId;
  }

  return post.id;
}

function nextPartsOf(
  { post, replies, highlighted = [], chosenWith = [] }: Readonly<XThreadValue>,
  byId: RepliesById,
  kept: Ids,
): Readonly<ReadonlyMap<string, XReply>> {
  const comments = new Set([...highlighted, ...chosenWith]);
  const firstByParent = new Map<string, XReply>();

  for (const reply of replies) {
    if (!kept.has(reply.id) || comments.has(reply.id) || !isByAuthor(post, reply)) continue;

    const parent = partParent(reply, byId, kept, post);

    if (parent === null || BigInt(reply.id) <= BigInt(parent)) continue;

    const first = firstByParent.get(parent);

    if (first === undefined || idOrder(reply, first) < 0) firstByParent.set(parent, reply);
  }

  return firstByParent;
}

function authorThreadOf(
  thread: Readonly<XThreadValue>,
  byId: RepliesById,
  kept: Ids,
): Array<Readonly<XReply>> {
  const nextParts = nextPartsOf(thread, byId, kept);
  const followUps: Array<XReply> = [];

  for (
    let next = nextParts.get(thread.post.id);
    next !== undefined;
    next = nextParts.get(next.id)
  ) {
    followUps.push(next);
  }

  return followUps;
}

export interface SavedPlaces {
  readonly followUps: Ids;
  readonly comments: Ids;
}

interface AcrossGaps {
  readonly thread: XReadThread;
  readonly gaps: number;
}

const ANSWERS_SOMEONE = /^\s*@\w/u;

export function postsBelowGaps({
  post,
  replies,
  highlighted,
}: Readonly<XReadThread>): ReadonlyArray<XReadReply> {
  const ids = new Set(replies.map(({ id }) => id));
  const comments = new Set(highlighted);

  return replies
    .filter(
      (reply) =>
        post.authorId !== undefined &&
        reply.authorId === post.authorId &&
        reply.parentId !== post.id &&
        !ids.has(reply.parentId) &&
        !comments.has(reply.id) &&
        hasPossibleParent(reply, post.id),
    )
    .toSorted(idOrder);
}

function goesOn(
  { id, parentAuthorId, text }: Readonly<XReadReply>,
  post: Readonly<XPost>,
  saved: Readonly<SavedPlaces>,
): boolean {
  return (
    saved.followUps.has(id) ||
    (parentAuthorId === post.authorId && !saved.comments.has(id) && !ANSWERS_SOMEONE.test(text))
  );
}

function comesFirst(
  belowGap: Readonly<XReply>,
  answer: Readonly<XReply>,
  { followUps }: Readonly<SavedPlaces>,
): boolean {
  return !followUps.has(answer.id) && BigInt(belowGap.parentId) < BigInt(answer.id);
}

export function acrossGaps(
  thread: Readonly<XReadThread>,
  belowGaps: ReadonlyArray<Readonly<XReadReply>>,
  saved: Readonly<SavedPlaces>,
): AcrossGaps {
  const { post, replies } = thread;
  const byId = new Map(replies.map((reply) => [reply.id, reply]));
  const nextParts = nextPartsOf(thread, byId, new Set(byId.keys()));
  const going = belowGaps.filter((reply) => goesOn(reply, post, saved));
  const partAbove = new Map<string, string>();
  const partAfter = (last: string): Readonly<XReply> | undefined => {
    const answer = nextParts.get(last);
    const belowGap = going.find(({ parentId }) => BigInt(parentId) > BigInt(last));

    if (belowGap === undefined) return answer;
    if (answer !== undefined && !comesFirst(belowGap, answer, saved)) return answer;

    partAbove.set(belowGap.id, last);

    return belowGap;
  };

  for (let part = partAfter(post.id); part !== undefined;) part = partAfter(part.id);

  return {
    gaps: partAbove.size,
    thread: {
      ...thread,
      replies: replies.map((reply) => withParent(reply, partAbove.get(reply.id) ?? reply.parentId)),
    },
  };
}

export function partText({ text, images }: Readonly<Pick<XPost, "text" | "images">>): string {
  return withImages(closedBlocks(text), images);
}

function fittingText(lead: string, followUps: ReadonlyArray<Readonly<XReply>>): Array<XReply> {
  const room = roomAfter(lead, NOT_SAVED_NOTE);

  const fitting: Array<XReply> = [];
  let used = 0;

  for (const followUp of followUps) {
    used += partBytes(partText(followUp));

    if (used > room) break;

    fitting.push(followUp);
  }

  return fitting;
}

function joinedParts(
  lead: string,
  followUps: ReadonlyArray<Readonly<XReply>>,
): { readonly joined: string; readonly placed: ReadonlyArray<PlacedXPost> } {
  const placed: Array<PlacedXPost> = [];
  let joined = lead;

  for (const { id, author, postedAt, ...followUp } of followUps) {
    const part = partText(followUp);

    if (part !== "") joined = `${joined}${PART_SEPARATOR}${part}`;

    placed.push({
      id,
      role: "follow-up",
      author,
      postedAt,
      start: joined.length - part.length,
      end: joined.length,
    });
  }

  return { joined, placed };
}

export function authorPartsOf(thread: Readonly<XThreadValue>): ReadonlyArray<Readonly<XReply>> {
  const byId = new Map(thread.replies.map((reply) => [reply.id, reply]));

  return authorThreadOf(thread, byId, new Set(byId.keys()));
}

type FollowUps = "join" | "leave-out";

export function joinedAuthorThread(
  thread: Readonly<XThreadValue>,
  kept: Ids,
  strict: Ids,
  followUps: FollowUps,
  gaps: number,
): JoinedAuthorThread {
  const { post, replies } = thread;
  const byId = new Map(replies.map((reply) => [reply.id, reply]));
  const shown = authorThreadOf(thread, byId, strict);
  const fitting = followUps === "join" ? fittingText(post.text, shown) : [];

  const refused = authorThreadOf(thread, byId, new Set(byId.keys())).filter(
    ({ id }) => !kept.has(id),
  );

  const parts = new Set([...shown, ...refused].map(({ id }) => id));
  const notSaved = refused.length + shown.length - fitting.length;
  const others = replies.filter(({ id }) => !parts.has(id));
  const keptOthers = new Set(others.filter(({ id }) => kept.has(id)).map(({ id }) => id));
  const leftOut = (thread.leftOut ?? 0) + others.length - keptOthers.size;

  const { joined, placed } = joinedParts(post.text, fitting);
  const text =
    notSaved + gaps > 0 && followUps === "join"
      ? `${joined}${PART_SEPARATOR}${NOT_SAVED_NOTE}`
      : joined;

  return {
    thread: {
      ...(leftOut > 0 ? { leftOut } : null),
      post: { ...post, text },
      replies: others
        .filter(({ id }) => keptOthers.has(id))
        .map((reply) => withParent(reply, survivingParent(reply, byId, keptOthers, post.id))),
    },
    followUps: placed,
    authorParts: parts.size,
  };
}
