/* oxlint-disable eslint/max-lines, typescript/prefer-readonly-parameter-types -- The model of an oracle writes the documented rule in one file, and it reads the generated conversation and fills the tally of the one read that owns it. */
import { X_REPLIES_KEPT_MAX, X_REPLIES_MIN } from "../src/core/contract/limits.ts";
import { X_API_POST_MICROS, X_API_USER_MICROS } from "../src/core/contract/x-api-contract.ts";
import {
  AUTHOR_HANDLE,
  LOOKUP_WORST_MICROS,
  declaredOf,
  pickedOf,
  worldOf,
} from "./x-conversation.ts";
import type { Post, Spec } from "./x-conversation.ts";
import type { Failure, Fault, Room } from "./x-loopback.ts";

export { X_REPLIES_KEPT_MAX };

const FULL_PAGE = 100;
const SMALLEST_PAGE = 10;
const SMALL_REPLIES = 100;
const SMALL_PAGES = 2;
const LIKES_STEPS = [100, 10, 1] as const;
const LIKES_SHARE_PERCENT = 80;
const PERCENT = 100;

export const LIMIT_NOTE = "api-replies-over-limit";
export const FEWER_NOTE = "x-fewer-replies";

export const STOPPED_NOTE = {
  "rate-limit": "api-replies-rate-limited",
  credits: "api-replies-out-of-credits",
  refused: "api-replies-refused",
  rejected: "api-replies-refused",
  unavailable: "api-replies-unanswered",
  unreadable: "api-replies-unanswered",
} as const satisfies Readonly<Record<Failure, string>>;

export type Ending = "complete" | "limit" | Failure;

export interface PlannedRead {
  readonly spec: Spec;
  readonly fault: Fault | null;
  readonly pick: boolean;
}

export interface Shown {
  readonly note: string | null;
  readonly fetch: "ok" | "unreadable";
  readonly retry: "paste" | null;
}

export interface Expected {
  readonly rootKept: boolean;
  readonly searches: number;
  readonly spent: number;
  readonly ending: Ending;
  readonly others: ReadonlyArray<string>;
  readonly author: ReadonlyArray<string>;
  readonly shown: Shown;
  readonly replies: ReadonlyArray<string>;
  readonly parts: ReadonlyArray<string>;
  readonly kept: ReadonlyArray<string> | null;
}

interface Pool {
  readonly posts: ReadonlyArray<Post>;
  readonly withUsers: boolean;
}

interface Run {
  readonly ids: Set<string>;
  searches: number;
  spent: number;
  ending: Ending | null;
  authorCut: boolean;
  repliesCut: boolean;
}

interface Page {
  readonly size: number;
  readonly more: boolean;
}

interface Stored {
  readonly replies: ReadonlyArray<string>;
  readonly parts: ReadonlyArray<string>;
  readonly others: number;
}

const priceOf = (posts: number, users: number): number =>
  posts * X_API_POST_MICROS + users * X_API_USER_MICROS;

const isAuthor = ({ handle }: Readonly<Post>): boolean => handle === AUTHOR_HANDLE;

const newestFirst = (posts: ReadonlyArray<Post>): ReadonlyArray<Post> =>
  posts.toSorted((first, second) => (BigInt(second.id) > BigInt(first.id) ? 1 : -1));

function failureCharge(how: Failure, size: number, withUsers: boolean): number {
  return how === "unavailable" || how === "unreadable" ? priceOf(size, withUsers ? size : 0) : 0;
}

function asked(
  run: Run,
  { posts, withUsers }: Readonly<Pool>,
  offset: number,
  context: Readonly<{ room: number; fault: Fault | null }>,
): Page | null {
  const size = Math.min(
    FULL_PAGE,
    Math.floor((context.room - run.spent) / priceOf(1, withUsers ? 1 : 0)),
  );

  if (size < SMALLEST_PAGE) {
    run.ending = "limit";

    return null;
  }

  run.searches += 1;

  if (context.fault?.at === run.searches) {
    run.spent += failureCharge(context.fault.how, size, withUsers);
    run.ending = context.fault.how;

    return null;
  }

  const page = posts.slice(offset, offset + size);
  const users = withUsers ? new Set(page.map(({ userId }) => userId)).size : 0;

  run.spent += priceOf(page.length, users);

  for (const { id, role } of page) if (role !== "root") run.ids.add(id);

  return { size, more: offset + size < posts.length };
}

const othersHeld = (run: Readonly<Run>, posts: ReadonlyArray<Post>): number =>
  posts.filter(({ id, role }) => role === "other" && run.ids.has(id)).length;

type Context = Readonly<{ room: number; fault: Fault | null; posts: ReadonlyArray<Post> }>;

function readSmall(run: Run, context: Context): void {
  const pool = { posts: newestFirst(context.posts), withUsers: true };
  let offset = 0;

  for (let page = 1; page <= SMALL_PAGES; page += 1) {
    const got = asked(run, pool, offset, context);

    if (got === null) return;

    run.repliesCut = got.size < FULL_PAGE && got.more;

    if (!got.more || othersHeld(run, context.posts) >= X_REPLIES_KEPT_MAX) return;

    offset += got.size;
  }
}

function readLarge(run: Run, context: Context): void {
  const { posts } = context;
  const author = asked(
    run,
    { posts: newestFirst(posts.filter((post) => isAuthor(post))), withUsers: false },
    0,
    context,
  );

  if (author === null) return;

  run.authorCut = author.size < FULL_PAGE && author.more;

  for (const likes of LIKES_STEPS) {
    if (othersHeld(run, posts) >= X_REPLIES_KEPT_MAX) return;

    const rung = {
      posts: newestFirst(posts.filter((post) => !isAuthor(post) && post.likes >= likes)),
      withUsers: true,
    };
    const got = asked(run, rung, 0, context);

    if (got === null) return;

    run.repliesCut = got.size < FULL_PAGE && got.more;
  }
}

function endingOf(run: Readonly<Run>, posts: ReadonlyArray<Post>): Ending {
  if (run.ending !== null) return run.ending;

  const held = othersHeld(run, posts);

  return run.authorCut || (run.repliesCut && held < X_REPLIES_KEPT_MAX) ? "limit" : "complete";
}

function likesShare(likes: ReadonlyArray<number>): number {
  const total = likes.reduce((sum, like) => sum + like, 0);
  let held = 0;

  for (const [count, like] of likes.entries()) {
    if (held * PERCENT >= total * LIKES_SHARE_PERCENT) return count;

    held += like;
  }

  return likes.length;
}

function chainOf(posts: ReadonlyArray<Post>, ids: ReadonlySet<string>): ReadonlyArray<string> {
  const chain: Array<string> = [];

  for (const post of posts.filter(({ role }) => role === "part")) {
    if (!ids.has(post.id)) break;

    chain.push(post.id);
  }

  return chain;
}

function rankedOf(posts: ReadonlyArray<Post>, ids: ReadonlySet<string>): ReadonlyArray<Post> {
  return posts
    .filter(({ id, role }) => role === "other" && ids.has(id))
    .toSorted(
      (first, second) =>
        second.likes - first.likes || (BigInt(first.id) < BigInt(second.id) ? -1 : 1),
    );
}

function storedOf(
  posts: ReadonlyArray<Post>,
  ids: ReadonlySet<string>,
  held: Stored,
  pick: string | null,
): Stored {
  const parts = chainOf(posts, ids);
  const ranked = rankedOf(posts, ids);
  const picked = posts.find(({ id }) => id === pick && ids.has(id));
  const keptFor = (count: number) => {
    const others = new Set(ranked.slice(0, count).map(({ id }) => id));

    if (picked?.parent !== undefined && picked.parent !== null && ids.has(picked.parent)) {
      others.add(picked.parent);
    }

    const answers = posts.filter(
      ({ role, parent, id }) =>
        role === "answer" &&
        ids.has(id) &&
        (id === picked?.id || (parent !== null && others.has(parent))),
    );

    return { others, answers };
  };
  let count = Math.min(
    ranked.length,
    Math.max(
      X_REPLIES_MIN,
      Math.min(X_REPLIES_KEPT_MAX, likesShare(ranked.map((post) => post.likes))),
    ),
  );
  const heldAll = held.replies.length + held.parts.length;
  const holds = (at: number): boolean => {
    const { others, answers } = keptFor(at);

    return parts.length + others.size + answers.length >= heldAll && others.size >= held.others;
  };

  while (count < ranked.length && !holds(count)) count += 1;

  const { others, answers } = keptFor(count);

  return {
    replies: [...others, ...answers.map(({ id }) => id)].toSorted(),
    parts,
    others: others.size,
  };
}

const keptOf = (pick: string, { replies }: Readonly<Stored>): ReadonlyArray<string> =>
  replies.includes(pick) ? [pick] : [];

const noteOf = (ending: Ending): string | null => {
  if (ending === "complete") return null;

  return ending === "limit" ? LIMIT_NOTE : STOPPED_NOTE[ending];
};

function readOf(read: Readonly<PlannedRead>, room: number) {
  const { spec } = read;
  const { posts } = worldOf(spec);
  const run: Run = {
    ids: new Set(),
    searches: 0,
    spent: priceOf(1, 1),
    ending: null,
    authorCut: false,
    repliesCut: false,
  };
  const declared = declaredOf(spec);
  const context = { room, fault: read.fault, posts };

  if (spec.link === "reply" || declared === 0) return { run, posts, ending: "complete" as const };

  if (declared > SMALL_REPLIES) readLarge(run, context);
  else readSmall(run, context);

  return { run, posts, ending: endingOf(run, posts) };
}

export function expectedReads(
  reads: ReadonlyArray<PlannedRead>,
  room: Readonly<Room>,
): ReadonlyArray<Expected> {
  const results: Array<Expected> = [];
  let stored: Stored = { replies: [], parts: [], others: 0 };
  let spent = 0;

  for (const read of reads) {
    const left = Math.min(room.item, room.day) - spent;

    if (left < LOOKUP_WORST_MICROS) break;

    const { run, posts, ending } = readOf(read, left);
    const pick = read.pick ? pickedOf(read.spec) : null;
    const candidate = storedOf(posts, run.ids, stored, pick);
    const fewer =
      candidate.replies.length + candidate.parts.length <
        stored.replies.length + stored.parts.length || candidate.others < stored.others;
    const note = noteOf(ending);

    results.push({
      rootKept: read.spec.link !== "reply",
      searches: run.searches,
      spent: run.spent,
      ending,
      others: posts
        .filter(({ id, role }) => role === "other" && run.ids.has(id))
        .map(({ id }) => id),
      author: posts
        .filter(({ id, role }) => role !== "other" && role !== "root" && run.ids.has(id))
        .map(({ id }) => id),
      shown: fewer
        ? { note: note ?? FEWER_NOTE, fetch: "unreadable", retry: note === null ? null : "paste" }
        : { note, fetch: "ok", retry: note === null ? null : "paste" },
      replies: fewer ? stored.replies : candidate.replies,
      parts: fewer ? stored.parts : candidate.parts,
      kept: results.length > 0 || pick === null ? null : keptOf(pick, fewer ? stored : candidate),
    });

    if (!fewer) stored = candidate;

    spent += run.spent;
  }

  return results;
}
