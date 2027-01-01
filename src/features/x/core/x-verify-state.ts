import { judgementOn, photosRejectedOn, rejectedJudged } from "../../../core/contract/x-verdict.ts";
import type { Judged } from "../../../core/contract/x-verdict.ts";
import type { XPost, XThreadValue } from "../../../core/contract/x-wire.ts";
import { authorPartsOf } from "./x-author-thread.ts";
import { joinedPost, leadingQuotes } from "./x-joined-post.ts";
import type { JoinedPost } from "./x-joined-post.ts";
import { MAX_LINKS, linkCount } from "./x-oembed.ts";
import type { StoredPost } from "./x-oembed.ts";
import { hasPossibleParent } from "./x-reply-order.ts";

const SLICE_REQUESTS = 40;

export type Progress =
  | { readonly kind: "asking"; readonly pending: ReadonlyArray<StoredPost> }
  | { readonly kind: "refused" }
  | (JoinedPost & {
      readonly kind: "ready";
      readonly dropped: number;
      readonly unverifiedTails: number;
      readonly photoless: number;
    });

function storedPost(
  { id, author, text, images }: Readonly<Pick<XPost, "id" | "author" | "text" | "images">>,
  role: StoredPost["role"],
): StoredPost {
  return { id, author, text, photos: images.length > 0, role };
}

function unjudged(
  posts: ReadonlyArray<StoredPost>,
  judgedSoFar: Judged,
): ReadonlyArray<StoredPost> {
  return posts.filter(({ id }) => judgementOn(judgedSoFar, id) === undefined);
}

function postsOf(thread: Readonly<XThreadValue>, judgedSoFar: Judged): ReadonlyArray<StoredPost> {
  const { post, replies } = thread;
  const chain = [post, ...leadingQuotes(post.quoted, judgedSoFar)].map((shown, index) =>
    storedPost(shown, {
      kind: index === 0 ? "root" : "quote",
      next: post.quoted[index]?.id ?? null,
    }),
  );

  const authorParts = new Set(authorPartsOf(thread).map(({ id }) => id));

  return [
    ...chain,
    ...replies.map((reply) =>
      storedPost(reply, { kind: "reply", recipientsMayBeOmitted: !authorParts.has(reply.id) }),
    ),
  ];
}

function costOf({ text, role }: Readonly<StoredPost>): number {
  return role.kind === "root" ? SLICE_REQUESTS : 2 + Math.min(linkCount(text), MAX_LINKS);
}

export function sliceOf(
  thread: Readonly<XThreadValue>,
  judgedSoFar: Judged,
): ReadonlyArray<StoredPost> {
  const pending = unjudged(postsOf(thread, judgedSoFar), judgedSoFar);

  const chosen: Array<StoredPost> = [];
  let planned = 0;

  for (const post of pending) {
    if (planned >= SLICE_REQUESTS) break;

    const total = planned + costOf(post);

    if (total > SLICE_REQUESTS && chosen.length > 0) break;

    chosen.push(post);
    planned = total;
  }

  return chosen;
}

export function startingJudged({ post, replies }: Readonly<XThreadValue>): Judged {
  return rejectedJudged(
    replies.filter((reply) => !hasPossibleParent(reply, post.id)).map(({ id }) => id),
  );
}

export function progressOf(thread: Readonly<XThreadValue>, judgedSoFar: Judged): Progress {
  if (judgementOn(judgedSoFar, thread.post.id) === "rejected") return { kind: "refused" };

  const posts = postsOf(thread, judgedSoFar);
  const pending = unjudged(posts, judgedSoFar);

  if (pending.length > 0) return { kind: "asking", pending };

  const kept = new Set(
    thread.replies
      .filter(({ id }) => judgementOn(judgedSoFar, id) !== "rejected")
      .map(({ id }) => id),
  );

  const joined = joinedPost(thread, kept, judgedSoFar);
  const shown = new Set([thread.post.id, ...kept, ...joined.quotes.map(({ id }) => id)]);

  return {
    kind: "ready",
    ...joined,
    dropped: thread.replies.length - kept.size,
    unverifiedTails: posts.filter(
      ({ id }) => judgementOn(judgedSoFar, id) === "tail-unverified" && shown.has(id),
    ).length,
    photoless: posts.filter(
      ({ id, photos }) => photos && photosRejectedOn(judgedSoFar, id) && shown.has(id),
    ).length,
  };
}
