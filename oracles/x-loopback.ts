/* oxlint-disable typescript/prefer-readonly-parameter-types -- The loopback handler takes the platform's Request and fills a tally as X's answers go out. */
import { X_API_POST_MICROS, X_API_USER_MICROS } from "../src/core/contract/x-api-contract.ts";
import { listening } from "../test/loopback-server.ts";
import { LOOKUP_WORST_MICROS, jsonOf, userOf, worldOf } from "./x-conversation.ts";
import type { Post, Spec, World } from "./x-conversation.ts";

const PAGE_MAX = 100;
const PAGE_MIN = 10;
const SECOND_MS = 1000;
const THIRTY_DAYS_MS = 30 * 24 * 3_600_000;
const RESET_WAIT_MS = 900_000;

export const FAILURES = [
  "rate-limit",
  "credits",
  "refused",
  "rejected",
  "unavailable",
  "unreadable",
] as const;

export type Failure = (typeof FAILURES)[number];

export interface Fault {
  readonly at: number;
  readonly how: Failure;
}

export interface Room {
  readonly item: number;
  readonly day: number;
}

export interface Served {
  searches: number;
  failure: Failure | null;
  spent: number;
  overrun: string | null;
  others: Set<string>;
  liked: Set<string>;
  author: Set<string>;
}

interface Loopback {
  world: World;
  fault: Readonly<Fault> | null;
  readonly room: Readonly<Room>;
  readonly served: Served;
}

interface Answer {
  readonly status: number;
  readonly body: string;
  readonly headers: Readonly<Record<string, string>>;
}

const micros = (posts: number, users: number): number =>
  posts * X_API_POST_MICROS + users * X_API_USER_MICROS;

const NO_HEADERS: Readonly<Record<string, string>> = {};

const answerOf = (status: number, body: string, headers = NO_HEADERS): Answer => ({
  status,
  body,
  headers,
});

function failedAnswer(how: Failure): Answer {
  switch (how) {
    case "rate-limit": {
      const reset = Math.floor((Date.now() + RESET_WAIT_MS) / SECOND_MS);

      return answerOf(429, JSON.stringify({ title: "Too Many Requests", status: 429 }), {
        "x-rate-limit-reset": String(reset),
      });
    }
    case "credits":
      return answerOf(
        402,
        JSON.stringify({ type: "https://api.x.com/2/problems/credits-depleted", status: 402 }),
      );
    case "refused":
      return answerOf(403, JSON.stringify({ title: "Forbidden", status: 403 }));
    case "rejected":
      return answerOf(401, JSON.stringify({ title: "Unauthorized", status: 401 }));
    case "unavailable":
      return answerOf(503, JSON.stringify({ title: "Service Unavailable", status: 503 }));
    case "unreadable":
      return answerOf(200, "{");
    default: {
      const exhaustive: never = how;

      return exhaustive;
    }
  }
}

const SEARCH = /^conversation_id:(\d+)(?: (-?)from:(\S+))?(?: min_likes:(\d+))?$/u;

interface Search {
  readonly authorOnly: boolean;
  readonly pool: ReadonlyArray<Post>;
}

function searchOf(world: World, params: URLSearchParams): Search | null {
  const parsed = SEARCH.exec(params.get("query") ?? "");

  if (parsed === null) return null;

  const [, conversation, negated, handle, minLikes] = parsed;
  const startTime = params.get("start_time");
  const startsAt = startTime === null ? Date.now() - THIRTY_DAYS_MS : Date.parse(startTime);
  const named = (post: Post) =>
    handle === undefined || (post.handle === handle) !== (negated === "-");
  const liked = (post: Post) => minLikes === undefined || post.likes >= Number(minLikes);

  return {
    authorOnly: handle !== undefined && negated !== "-",
    pool: (conversation === world.rootId ? world.posts : [])
      .filter((post) => post.postedAt >= startsAt && named(post) && liked(post))
      .toSorted((one, other) => (BigInt(other.id) > BigInt(one.id) ? 1 : -1)),
  };
}

interface Answered {
  readonly answer: Answer;
  readonly worst: number;
  readonly charge: number;
  readonly failed: Failure | null;
  readonly delivered: ReadonlyArray<Post>;
}

const listOf = (params: URLSearchParams, name: string): ReadonlyArray<string> =>
  (params.get(name) ?? "").split(",");

function lookedUp({ world }: Readonly<Loopback>, id: string, params: URLSearchParams): Answered {
  const post = world.posts.find((candidate) => candidate.id === id);
  const found = { worst: LOOKUP_WORST_MICROS, failed: null, delivered: [] } as const;

  if (post === undefined) return { ...found, answer: answerOf(404, "{}"), charge: 0 };

  const users = listOf(params, "expansions").includes("author_id") ? [userOf(post)] : [];
  const body = { data: jsonOf(post, world, listOf(params, "tweet.fields")), includes: { users } };

  return { ...found, answer: answerOf(200, JSON.stringify(body)), charge: micros(1, users.length) };
}

function pageOf(world: World, search: Search, size: number, params: URLSearchParams) {
  const token = params.get("pagination_token");
  const offset = token === null ? 0 : Number(token.slice(1));
  const page = search.pool.slice(offset, offset + size);
  const users = listOf(params, "expansions").includes("author_id")
    ? [...new Map(page.map((post) => [post.userId, userOf(post)])).values()]
    : [];
  const meta = { result_count: page.length };
  const nextMeta =
    offset + size < search.pool.length
      ? { ...meta, next_token: "p" + String(offset + size) }
      : meta;
  const data = page.map((post) => jsonOf(post, world, listOf(params, "tweet.fields")));
  const bodies = [
    { meta: nextMeta },
    { data, meta: nextMeta },
    { data, includes: { users }, meta: nextMeta },
  ];
  const body = bodies[page.length === 0 ? 0 : users.length === 0 ? 1 : 2];

  return { page, users: users.length, answer: answerOf(200, JSON.stringify(body)) };
}

function searched(loopback: Readonly<Loopback>, params: URLSearchParams): Answered {
  const { world, fault, served } = loopback;
  const size = Number(params.get("max_results") ?? "10");
  const search = searchOf(world, params);
  const worst = micros(size, search?.authorOnly === true ? 0 : size);
  const none = { worst, delivered: [], charge: 0 } as const;

  served.searches += 1;

  if (fault?.at === served.searches) {
    const answer = failedAnswer(fault.how);

    return {
      ...none,
      answer,
      failed: fault.how,
      charge: answer.status >= 500 || answer.status === 200 ? worst : 0,
    };
  }

  if (!Number.isInteger(size) || size < PAGE_MIN || size > PAGE_MAX || search === null) {
    const refused = answerOf(400, JSON.stringify({ title: "Invalid Request", status: 400 }));

    return { ...none, answer: refused, failed: null };
  }

  const { page, users, answer } = pageOf(world, search, size, params);

  return { worst, answer, charge: micros(page.length, users), failed: null, delivered: page };
}

function tallied(
  served: Served,
  { worst, failed, charge, delivered }: Readonly<Answered>,
  left: number,
  path: string,
): void {
  if (worst > left && served.overrun === null) {
    served.overrun = path + " asked for " + String(worst) + " with " + String(left) + " left";
  }

  served.failure ??= failed;
  served.spent += charge;

  for (const { id, role, likes } of delivered) {
    if (role === "other") {
      served.others.add(id);
      if (likes > 0) served.liked.add(id);
    } else if (role !== "root") served.author.add(id);
  }
}

function handler(loopback: Readonly<Loopback>) {
  const { room, served } = loopback;

  return (request: Request): Response => {
    const url = new URL(request.url);
    const looked = /^\/2\/tweets\/(\d+)$/u.exec(url.pathname);

    if (looked === null && url.pathname !== "/2/tweets/search/all") {
      return new Response("{}", { status: 404 });
    }

    const left = Math.min(room.item, room.day) - served.spent;
    const answered =
      looked === null
        ? searched(loopback, url.searchParams)
        : lookedUp(loopback, looked[1] ?? "", url.searchParams);

    tallied(served, answered, left, url.pathname);

    const { status, body, headers } = answered.answer;

    return new Response(body, { status, headers });
  };
}

export async function startLoopback(spec: Readonly<Spec>, room: Readonly<Room>) {
  const world = worldOf(spec);
  const served: Served = {
    searches: 0,
    failure: null,
    spent: 0,
    overrun: null,
    others: new Set(),
    liked: new Set(),
    author: new Set(),
  };
  const loopback: Loopback = { world, fault: null, room, served };
  const server = await listening(handler(loopback));

  return {
    served,
    linkId: world.linkId,
    url: server.url,
    stop: () => server.stop(),
    begin: (fault: Readonly<Fault> | null, next: Readonly<Spec>) => {
      loopback.world = worldOf(next);
      loopback.fault = fault;
      served.searches = 0;
      served.failure = null;
      served.others = new Set();
      served.liked = new Set();
      served.author = new Set();
    },
  };
}
