import { withImages } from "../../../core/contract/x-images.ts";
import { PART_SEPARATOR } from "../../../core/contract/x-quote-block.ts";
import type { XPost, XReply, XThreadValue } from "../../../core/contract/x-wire.ts";
import type { PlacedXPost } from "../../source/core/stored-thread.ts";
import { isByAuthor } from "../../source/core/thread-parse.ts";
import { closedBlocks } from "./x-blocks.ts";
import { partBytes, roomAfter } from "./x-inline-room.ts";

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

function followUpTo(
  tipId: string,
  { post, replies }: Readonly<XThreadValue>,
  byId: RepliesById,
  kept: Ids,
): XReply | undefined {
  return replies
    .filter(
      (reply) =>
        kept.has(reply.id) &&
        BigInt(reply.id) > BigInt(tipId) &&
        isByAuthor(post, reply) &&
        partParent(reply, byId, kept, post) === tipId,
    )
    .toSorted((first, second) => (BigInt(first.id) < BigInt(second.id) ? -1 : 1))
    .at(0);
}

function authorThreadOf(
  thread: Readonly<XThreadValue>,
  byId: RepliesById,
  kept: Ids,
): Array<Readonly<XReply>> {
  const followUps: Array<XReply> = [];

  for (
    let next = followUpTo(thread.post.id, thread, byId, kept);
    next !== undefined;
    next = followUpTo(next.id, thread, byId, kept)
  ) {
    followUps.push(next);
  }

  return followUps;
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
    notSaved > 0 && followUps === "join" ? `${joined}${PART_SEPARATOR}${NOT_SAVED_NOTE}` : joined;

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
