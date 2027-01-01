import { z } from "zod";

import { X_QUOTES_MAX, X_REPLIES_KEPT_MAX } from "../../../core/contract/limits.ts";
import { SECOND_MS } from "../../../core/contract/time-units.ts";
import {
  X_API_LOOKUP_WORST,
  X_MEDIA_MAX,
  resourcesMicros,
} from "../../../core/contract/x-api-contract.ts";
import type { XApiResources } from "../../../core/contract/x-api-contract.ts";

const POST_FIELDS =
  "created_at,author_id,conversation_id,referenced_tweets,note_tweet,public_metrics,attachments,entities";

const LOOKUP_QUERY = {
  "tweet.fields": POST_FIELDS,
  expansions:
    "author_id,referenced_tweets.id,referenced_tweets.id.author_id,attachments.media_keys",
  "user.fields": "username,name,profile_image_url",
  "media.fields": "type,url",
};

const AUTHOR_QUERY = {
  "tweet.fields": `${POST_FIELDS},in_reply_to_user_id`,
  expansions: "attachments.media_keys",
  "media.fields": "type,url",
};

const REPLIES_QUERY = {
  "tweet.fields": POST_FIELDS,
  expansions: "author_id",
  "user.fields": "username,name,profile_image_url",
};

const QUOTE_LOOKUPS_MAX = X_QUOTES_MAX - 1;

const PAGE_MAX = 100;

const PAGE_MIN = 10;

const AUTHOR_PAGES_MAX = 40;

const SMALL_CONVERSATION = 100;

const SMALL_PAGES_MAX = 2;

const LIKES_LADDER = [100, 10, 1] as const;

export type SearchStep = "author" | "replies";

interface SearchDone {
  readonly step: SearchStep;
  readonly minLikes: number | null;
  readonly nextToken: string | null;
  readonly cut: boolean;
}

export interface PlanFacts {
  readonly statusId: string;
  readonly root: {
    readonly conversationId: string;
    readonly author: string;
    readonly replyCount: number | null;
    readonly postedAt: number | null;
  } | null;
  readonly quoteToExpand: string | null;
  readonly quoteLookups: number;
  readonly searches: ReadonlyArray<SearchDone>;
  readonly repliesByOthers: number;
}

const AUTHOR_POST_WORST = { posts: 1, users: 0, media: X_MEDIA_MAX } as const;

const REPLY_WORST = { posts: 1, users: 1, media: 0 } as const;

const WorstSchema = z.object({ posts: z.number(), users: z.number() }).readonly();

export const XApiAskedSchema = z
  .discriminatedUnion("step", [
    z.object({ step: z.literal("root"), worst: WorstSchema }),
    z.object({ step: z.literal("quote"), worst: WorstSchema, postId: z.string() }),
    z.object({ step: z.literal("author"), worst: WorstSchema }),
    z.object({ step: z.literal("replies"), worst: WorstSchema, minLikes: z.number().nullable() }),
  ])
  .readonly();

export type XApiAsked = z.infer<typeof XApiAskedSchema>;

export type XApiRequest = XApiAsked & { readonly path: string; readonly worst: XApiResources };

export function cutByLimit(size: number, nextToken: string | null): boolean {
  return size < PAGE_MAX && nextToken !== null;
}

export function isSearch(request: Readonly<XApiRequest>): boolean {
  return request.step === "author" || request.step === "replies";
}

type NextStep =
  | { readonly kind: "request"; readonly request: XApiRequest }
  | { readonly kind: "done" }
  | { readonly kind: "over-limit" }
  | { readonly kind: "no-way-on" };

const DONE: NextStep = { kind: "done" };

const OVER_LIMIT: NextStep = { kind: "over-limit" };

const NO_WAY_ON: NextStep = { kind: "no-way-on" };

function pathOf(path: string, query: Readonly<Record<string, string>>): string {
  return `${path}?${new URLSearchParams(query).toString()}`;
}

function lookup(step: "root" | "quote", id: string, left: number): NextStep {
  if (resourcesMicros(X_API_LOOKUP_WORST) > left) return OVER_LIMIT;

  const asked = { path: pathOf(`/2/tweets/${id}`, LOOKUP_QUERY), worst: X_API_LOOKUP_WORST };

  return {
    kind: "request",
    request: step === "root" ? { ...asked, step } : { ...asked, step, postId: id },
  };
}

interface Search {
  readonly step: SearchStep;
  readonly query: string;
  readonly minLikes: number | null;
  readonly token: string | null;
  readonly startTime: string;
}

function search(
  { step, query, minLikes, token, startTime }: Readonly<Search>,
  left: number,
): NextStep {
  const { users, media } = step === "author" ? AUTHOR_POST_WORST : REPLY_WORST;
  const size = Math.min(PAGE_MAX, Math.floor(left / resourcesMicros({ posts: 1, users, media })));

  if (size < PAGE_MIN) return OVER_LIMIT;

  const fields = step === "author" ? AUTHOR_QUERY : REPLIES_QUERY;
  const paging = token === null ? {} : { pagination_token: token };

  const asked = {
    path: pathOf("/2/tweets/search/all", {
      query,
      start_time: startTime,
      max_results: String(size),
      ...fields,
      ...paging,
    }),
    worst: { posts: size, users: size * users, media: size * media },
  };

  return {
    kind: "request",
    request: step === "author" ? { ...asked, step } : { ...asked, step, minLikes },
  };
}

type Root = Omit<NonNullable<PlanFacts["root"]>, "postedAt"> & { readonly postedAt: string };

function searchStartOf(postedAt: number): string {
  return new Date(Math.floor(postedAt / SECOND_MS) * SECOND_MS).toISOString().replace(".000Z", "Z");
}

function authorThread(facts: Readonly<PlanFacts>, root: Root, left: number): NextStep {
  const tokens = facts.searches.flatMap(({ step, nextToken }) =>
    step === "author" ? [nextToken] : [],
  );
  const token = tokens.at(-1);

  if (token === null) return DONE;

  if (
    token !== undefined &&
    (tokens.length >= AUTHOR_PAGES_MAX || tokens.indexOf(token) < tokens.length - 1)
  ) {
    return NO_WAY_ON;
  }

  return search(
    {
      step: "author",
      query: `conversation_id:${root.conversationId} from:${root.author}`,
      minLikes: null,
      token: token ?? null,
      startTime: root.postedAt,
    },
    left,
  );
}

function smallConversation(facts: Readonly<PlanFacts>, root: Root, left: number): NextStep {
  const pages = facts.searches.filter(({ step }) => step === "replies");
  const token = pages.at(-1)?.nextToken ?? null;

  if (
    pages.length > 0 &&
    (token === null ||
      pages.length >= SMALL_PAGES_MAX ||
      facts.repliesByOthers >= X_REPLIES_KEPT_MAX)
  ) {
    return DONE;
  }

  return search(
    {
      step: "replies",
      query: `conversation_id:${root.conversationId} -from:${root.author}`,
      minLikes: null,
      token,
      startTime: root.postedAt,
    },
    left,
  );
}

function largeConversation(facts: Readonly<PlanFacts>, root: Root, left: number): NextStep {
  if (facts.repliesByOthers >= X_REPLIES_KEPT_MAX) return DONE;

  const asked = new Set(facts.searches.map(({ minLikes }) => minLikes));
  const minLikes = LIKES_LADDER.find((likes) => !asked.has(likes));

  return minLikes === undefined
    ? DONE
    : search(
        {
          step: "replies",
          query: `conversation_id:${root.conversationId} -from:${root.author} min_likes:${String(minLikes)}`,
          minLikes,
          token: null,
          startTime: root.postedAt,
        },
        left,
      );
}

function heldBack(facts: Readonly<PlanFacts>): boolean {
  return (
    facts.searches.findLast(({ step }) => step === "replies")?.cut === true &&
    facts.repliesByOthers < X_REPLIES_KEPT_MAX
  );
}

function planned(facts: Readonly<PlanFacts>, left: number): NextStep {
  const { root } = facts;

  if (root === null) return lookup("root", facts.statusId, left);

  if (facts.quoteToExpand !== null && facts.quoteLookups < QUOTE_LOOKUPS_MAX) {
    return lookup("quote", facts.quoteToExpand, left);
  }

  if (root.replyCount === 0 || root.conversationId !== facts.statusId) return DONE;

  if (root.postedAt === null) return NO_WAY_ON;

  const searched = { ...root, postedAt: searchStartOf(root.postedAt) };
  const author = authorThread(facts, searched, left);

  if (author.kind !== "done") return author;

  return root.replyCount === null || root.replyCount <= SMALL_CONVERSATION
    ? smallConversation(facts, searched, left)
    : largeConversation(facts, searched, left);
}

export function nextRequest(facts: Readonly<PlanFacts>, left: number): NextStep {
  const next = planned(facts, left);

  return next.kind === "done" && heldBack(facts) ? OVER_LIMIT : next;
}
