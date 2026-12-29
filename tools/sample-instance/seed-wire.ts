import { X_POSTED_AT } from "./clock.ts";
import type { XPost, XThread } from "./seed-types.ts";

const POSTED_AT = new Date(X_POSTED_AT).toISOString().slice(0, 19) + "Z";

const dated = (post: Readonly<XPost>) => ({
  id: post.id,
  author: post.author,
  text: post.text,
  postedAt: POSTED_AT,
  images: [],
});

export function xThread(thread: Readonly<XThread>): string {
  const { quoted = [], replies } = thread;

  return JSON.stringify({
    post: {
      ...dated(thread),
      replies: replies.length,
      quoted: quoted.map((quote) => dated(quote)),
    },
    replies: replies.map((reply) =>
      Object.assign(dated(reply), { parentId: reply.parentId, likes: reply.likes }),
    ),
  });
}
