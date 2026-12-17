import { X_API_POST_MICROS, X_API_USER_MICROS } from "../src/core/contract/x-api-contract.ts";

export const AUTHOR_ID = "71";
export const AUTHOR_HANDLE = "reader_one";
export const ROOT_TEXT = "The first post of the conversation";

const FIRST_ID = 1_900_000_000_000_000_000n;
const ID_STEP = 10n;
const POSTED_AT = Date.parse("2025-01-01T10:00:00.900Z");
const SECOND_MS = 1000;
const REPLY_LINK_REPLIES = 3;
const BULK_BYTES = 24_000;

export const LOOKUP_WORST_MICROS = 4 * X_API_POST_MICROS + 4 * X_API_USER_MICROS;

export interface Spec {
  readonly others: ReadonlyArray<number>;
  readonly parts: number;
  readonly answers: number;
  readonly answerLikes: number;
  readonly lateThread: boolean;
  readonly hidden: number;
  readonly link: "first" | "reply";
  readonly bulk: boolean;
}

type Role = "root" | "other" | "part" | "answer";

export interface Post {
  readonly id: string;
  readonly role: Role;
  readonly handle: string;
  readonly userId: string;
  readonly likes: number;
  readonly parent: string | null;
  readonly postedAt: number;
}

export interface World {
  readonly bulk: boolean;
  readonly rootId: string;
  readonly linkId: string;
  readonly declared: number;
  readonly posts: ReadonlyArray<Post>;
}

export function pickedOf(spec: Readonly<Spec>): string | null {
  return worldOf(spec).posts.find(({ role }) => role === "answer")?.id ?? null;
}

export const declaredOf = (spec: Readonly<Spec>): number =>
  spec.others.length + (spec.parts > 0 ? 1 : 0) + spec.hidden;

const idAt = (position: number): string => String(FIRST_ID + BigInt(position) * ID_STEP);

function linkOf(link: Spec["link"], posts: ReadonlyArray<Post>): string {
  const firstOther = posts.find(({ role }) => role === "other");

  return link === "reply" && firstOther !== undefined ? firstOther.id : (posts[0]?.id ?? "");
}

export function worldOf(spec: Readonly<Spec>): World {
  const rootId = idAt(0);
  const posts: Array<Post> = [];

  const add = (post: Omit<Post, "id" | "postedAt">): string => {
    const position = posts.length;

    posts.push({ ...post, id: idAt(position), postedAt: POSTED_AT + position * SECOND_MS });

    return idAt(position);
  };

  const byAuthor = { handle: AUTHOR_HANDLE, userId: AUTHOR_ID, likes: 0 } as const;
  const answerBy = { ...byAuthor, likes: spec.answerLikes } as const;

  add({ ...byAuthor, role: "root", parent: null });

  const addThread = () => {
    let parent = rootId;

    for (let part = 0; part < spec.parts; part += 1) {
      parent = add({ ...byAuthor, role: "part", parent });
    }
  };

  if (!spec.lateThread) addThread();

  spec.others.forEach((likes, at) => {
    const asked = add({
      role: "other",
      handle: "u" + String(at),
      userId: String(1000 + at),
      likes,
      parent: rootId,
    });

    if (at < spec.answers) add({ ...answerBy, role: "answer", parent: asked });
  });

  if (spec.lateThread) addThread();

  return {
    bulk: spec.bulk,
    rootId,
    linkId: linkOf(spec.link, posts),
    declared: declaredOf(spec),
    posts,
  };
}

function repliesOf(post: Post, world: World): number {
  if (post.id !== world.linkId) return 0;

  return post.role === "root" ? world.declared : REPLY_LINK_REPLIES;
}

function bulkText(text: string): string {
  return text + " " + "w".repeat(BULK_BYTES - text.length - 1);
}

export function jsonOf(post: Post, world: World, fields: ReadonlyArray<string>) {
  const asked = <Value>(field: string, value: Value): Value | undefined =>
    fields.includes(field) ? value : undefined;
  const text =
    post.role === "root"
      ? ROOT_TEXT
      : post.role + " " + post.id + " with words that a reader keeps";
  const bulky = world.bulk && (post.role === "other" || post.role === "answer");

  return {
    id: post.id,
    text,
    note_tweet: bulky ? asked("note_tweet", { text: bulkText(text) }) : undefined,
    edit_history_tweet_ids: [post.id],
    author_id: asked("author_id", post.userId),
    conversation_id: asked("conversation_id", world.rootId),
    created_at: asked("created_at", new Date(post.postedAt).toISOString()),
    public_metrics: asked("public_metrics", {
      reply_count: repliesOf(post, world),
      like_count: post.likes,
    }),
    referenced_tweets:
      post.parent === null
        ? undefined
        : asked("referenced_tweets", [{ type: "replied_to", id: post.parent }]),
  };
}

export const userOf = (post: Post) => ({
  id: post.userId,
  username: post.handle,
  name: "Name of " + post.handle,
});
