import { X_QUOTES_MAX } from "../../../core/contract/limits.ts";
import { isXProfileImage, onlyXImages } from "../../../core/contract/x-images.ts";
import { XHandle, xDisplayName } from "../../../core/contract/x-wire.ts";
import type { XReadReply, XReadThread, XQuoted } from "../../../core/contract/x-wire.ts";
import { isByAuthor } from "../../source/core/thread-parse.ts";
import { cutByLimit } from "./x-api-plan.ts";
import type { PlanFacts, SearchStep } from "./x-api-plan.ts";
import { postedAtOf, referenced, shownText } from "./x-api-posts.ts";
import type { ApiPost, Includes, Lookup, SearchPage } from "./x-api-posts.ts";

interface SearchRead {
  readonly step: SearchStep;
  readonly minLikes: number | null;
  readonly size: number;
  readonly page: SearchPage;
}

export interface XApiReads {
  readonly statusId: string;
  readonly root: Lookup | null;
  readonly quotesAsked: ReadonlyArray<string>;
  readonly quoteLookups: ReadonlyArray<Lookup>;
  readonly searches: ReadonlyArray<SearchRead>;
  readonly authorPageLost: boolean;
}

interface Known {
  readonly posts: Readonly<ReadonlyMap<string, ApiPost>>;
  readonly users: Readonly<
    ReadonlyMap<
      string,
      Readonly<Pick<Includes["users"][number], "username" | "name" | "profile_image_url">>
    >
  >;
  readonly photos: Readonly<ReadonlyMap<string, string>>;
}

function lookupsOf(reads: Readonly<XApiReads>): ReadonlyArray<Lookup> {
  return reads.root === null ? reads.quoteLookups : [reads.root, ...reads.quoteLookups];
}

function usersOf(includes: ReadonlyArray<Includes>): Known["users"] {
  const known = new Map<string, Includes["users"][number]>();
  for (const user of includes.flatMap((part) => part.users)) {
    const existing = known.get(user.id);
    known.set(user.id, {
      id: user.id,
      username: existing?.username ?? user.username,
      name: existing?.name ?? xDisplayName(user.name) ?? undefined,
      profile_image_url:
        existing?.profile_image_url ??
        (user.profile_image_url !== undefined && isXProfileImage(user.profile_image_url)
          ? user.profile_image_url
          : undefined),
    });
  }
  return known;
}

function knownOf(reads: Readonly<XApiReads>): Known {
  const lookups = lookupsOf(reads);
  const includes: ReadonlyArray<Includes> = [
    ...lookups.map((answer) => answer.includes),
    ...reads.searches.map(({ page }) => page.includes),
  ];
  const posts = lookups.flatMap(({ data, includes: { tweets } }) =>
    data === undefined ? tweets : [data].concat(tweets),
  );

  return {
    posts: new Map(posts.map((post) => [post.id, post])),
    users: usersOf(includes),
    photos: new Map(
      includes
        .flatMap(({ media }) => media)
        .flatMap(({ media_key: key, type, url }) =>
          type === "photo" && url !== undefined ? [[key, url] as const] : [],
        ),
    ),
  };
}

function photosOf(post: ApiPost, known: Readonly<Known>): Array<string> {
  return onlyXImages(
    (post.attachments?.media_keys ?? []).flatMap((key) => {
      const url = known.photos.get(key);

      return url === undefined ? [] : [url];
    }),
  );
}

function handleOf(authorId: string, known: Readonly<Known>): string | null {
  const handle = known.users.get(authorId)?.username;

  return handle !== undefined && XHandle.safeParse(handle).success ? handle : null;
}

function profileOf(authorId: string, known: Readonly<Known>) {
  const user = known.users.get(authorId);
  if (user === undefined) return {};
  return { displayName: user.name, profileImageUrl: user.profile_image_url };
}

interface Quoted {
  readonly post: ApiPost;
  readonly author: string;
}

function chainOf(root: ApiPost | undefined, known: Readonly<Known>): ReadonlyArray<Quoted> {
  const chain: Array<Quoted> = [];
  let next = root === undefined ? null : referenced(root, "quoted");

  while (next !== null && chain.length < X_QUOTES_MAX) {
    const post = known.posts.get(next);
    const author = post === undefined ? null : handleOf(post.author_id, known);

    if (post === undefined || author === null) break;

    chain.push({ post, author });
    next = referenced(post, "quoted");
  }

  return chain;
}

function quotedOf(
  { post, author }: Readonly<Quoted>,
  quoteShown: boolean,
  known: Readonly<Known>,
): XQuoted {
  return {
    id: post.id,
    author,
    ...profileOf(post.author_id, known),
    text: shownText(post, quoteShown),
    postedAt: postedAtOf(post),
    images: photosOf(post, known),
  };
}

interface Candidate {
  readonly post: ApiPost;
  readonly author: string;
  readonly parentId: string;
}

function candidatesOf(
  reads: Readonly<XApiReads>,
  { post: root, author: rootAuthor }: Readonly<Quoted>,
  chain: ReadonlyArray<Quoted>,
  known: Readonly<Known>,
): ReadonlyArray<Candidate> {
  const left = new Set([root.id, ...chain.map(({ post }) => post.id)]);
  const found = new Map<string, Candidate>();

  for (const { page } of reads.searches) {
    for (const post of page.data) {
      const parentId = referenced(post, "replied_to");
      const author =
        post.author_id === root.author_id ? rootAuthor : handleOf(post.author_id, known);

      if (!left.has(post.id) && !found.has(post.id) && parentId !== null && author !== null) {
        found.set(post.id, { post, author, parentId });
      }
    }
  }

  return [...found.values()];
}

function replyOf(
  { post, author, parentId }: Readonly<Candidate>,
  known: Readonly<Known>,
): XReadReply {
  return {
    id: post.id,
    parentId,
    author,
    authorId: post.author_id,
    ...profileOf(post.author_id, known),
    text: shownText(post, false),
    postedAt: postedAtOf(post),
    likes: post.public_metrics?.like_count ?? null,
    replies: post.public_metrics?.reply_count ?? null,
    parentAuthorId: post.in_reply_to_user_id,
    images: photosOf(post, known),
  };
}

function threadFrom(
  reads: Readonly<XApiReads>,
  chain: ReadonlyArray<Quoted>,
  known: Readonly<Known>,
): XReadThread | null {
  const root = reads.root?.data;
  const author = root === undefined ? null : handleOf(root.author_id, known);

  if (root === undefined || author === null) return null;

  const candidates = candidatesOf(reads, { post: root, author }, chain, known);

  return {
    post: {
      id: root.id,
      author,
      authorId: root.author_id,
      ...profileOf(root.author_id, known),
      text: shownText(root, chain.length > 0),
      postedAt: postedAtOf(root),
      replies: root.public_metrics?.reply_count ?? null,
      images: photosOf(root, known),
      quoted: chain.map((quoted, at) => quotedOf(quoted, at + 1 < chain.length, known)),
    },
    replies: candidates.map((candidate) => replyOf(candidate, known)),
  };
}

export function threadOf(reads: Readonly<XApiReads>): XReadThread | null {
  const known = knownOf(reads);

  return threadFrom(reads, chainOf(reads.root?.data, known), known);
}

function quoteToExpand(
  reads: Readonly<XApiReads>,
  chain: ReadonlyArray<Quoted>,
  known: Readonly<Known>,
): string | null {
  const last = chain.at(-1)?.post;

  if (last === undefined || chain.length >= X_QUOTES_MAX) return null;

  const next = referenced(last, "quoted");
  const looked = reads.quotesAsked.includes(last.id);

  return next === null || known.posts.has(next) || looked ? null : last.id;
}

export function authorPostsMissing(reads: Readonly<XApiReads>, stopped: boolean): boolean {
  const last = reads.searches.findLast(({ step }) => step === "author");

  return (
    reads.authorPageLost || (last === undefined ? stopped : last.page.meta.next_token !== undefined)
  );
}

export function factsOf(reads: Readonly<XApiReads>): PlanFacts {
  const root = reads.root?.data;
  const known = knownOf(reads);
  const chain = chainOf(root, known);
  const thread = threadFrom(reads, chain, known);

  return {
    statusId: reads.statusId,
    root:
      root === undefined || thread === null
        ? null
        : {
            conversationId: root.conversation_id ?? root.id,
            author: thread.post.author,
            replyCount: root.public_metrics?.reply_count ?? null,
            postedAt: thread.post.postedAt,
          },
    quoteToExpand: quoteToExpand(reads, chain, known),
    quoteLookups: reads.quoteLookups.length,
    searches: reads.searches.map(({ step, minLikes, size, page }) => {
      const nextToken = page.meta.next_token ?? null;

      return { step, minLikes, nextToken, cut: cutByLimit(size, nextToken) };
    }),
    repliesByOthers: thread?.replies.filter((reply) => !isByAuthor(thread.post, reply)).length ?? 0,
  };
}
