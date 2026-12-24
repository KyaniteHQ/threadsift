import type { Json } from "./instance.ts";

const POST_ID = "1000000000000000001";

const SQLITE_FACT =
  "Run sqlite3 app.db '.backup copy.db' while writers are busy, then open copy.db and run PRAGMA integrity_check before you trust it.";

export const SECOND_FACT =
  "The same command works from the Python module as connection.backup(target), which copies page by page without locking writers out.";

type Reply = {
  readonly id: string;
  readonly parentId: string;
  readonly author: string;
  readonly text: string;
  readonly postedAt: string | null;
  readonly likes: number | null;
};

export const reply = (
  id: bigint,
  parentId: string | bigint,
  fields: Partial<Reply> = {},
): Reply => ({
  id: String(id),
  parentId: String(parentId),
  author: "bob",
  text: SQLITE_FACT,
  postedAt: "2026-03-04T10:00:00Z",
  likes: 3,
  ...fields,
});

export const thread = (replies: ReadonlyArray<Reply>, post: Record<string, string> = {}) => ({
  post: {
    id: POST_ID,
    author: "someone",
    text: "How do you back up a SQLite file while the app is writing to it?\n\nA plain copy tore a page last week.",
    postedAt: "2026-03-04T09:00:00Z",
    replies: replies.length,
    ...post,
  },
  replies,
});

export const authored = (postId = POST_ID): ReturnType<typeof thread> =>
  thread(
    [
      reply(1_000_000_000_000_000_011n, postId, { postedAt: "2026-03-04T10:05:00Z", likes: 12 }),
      reply(1_000_000_000_000_000_012n, 1_000_000_000_000_000_011n, {
        author: "Someone",
        text: SECOND_FACT,
        postedAt: "2026-03-04T10:10:00Z",
        likes: null,
      }),
      reply(1_000_000_000_000_000_013n, postId, {
        author: "carol",
        text: "lol",
        postedAt: "2026-03-04T10:01:00Z",
      }),
      reply(1_000_000_000_000_000_014n, postId, {
        author: "AutoModerator",
        text: "Remember the rules of the community.",
        postedAt: "2026-03-04T10:02:00Z",
      }),
      reply(1_000_000_000_000_000_015n, postId, { author: "dave", text: "", postedAt: null }),
      reply(1_000_000_000_000_000_016n, 1_000_000_000_000_000_012n, {
        author: "erin",
        postedAt: null,
        likes: 0,
      }),
    ],
    { id: postId },
  );

const QUOTE_ID = "1000000000000000100";

export const withQuote = (value: ReturnType<typeof thread>, id = QUOTE_ID): Json => ({
  ...value,
  post: {
    ...value.post,
    quoted: [{ id, author: "carol", text: "q", postedAt: "2026-03-04T08:00:00Z" }],
  },
});
