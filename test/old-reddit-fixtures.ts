import { parseLink } from "../src/core/contract/links.ts";
import type { Instance } from "./instance.ts";

export const redditAddressOf = (id: string) =>
  `https://www.reddit.com/r/links/comments/${id}/a_post/`;

interface OldPost {
  readonly text?: string;
  readonly reply?: string;
  readonly linkedUrl?: string;
  readonly postLink?: string;
}

export function oldRedditItem({ database }: Readonly<Instance>, id: string, text?: string): number {
  const address = redditAddressOf(id);
  const { normalizedUrl } = parseLink(address);

  database.exec(
    "insert into items (source, kind, normalized_url, original_url, saved_at, title, author, community, fetched_at, fetch_result, post_text) values ('reddit', 'reddit-post', ?, ?, 1, ?, 'poster', 'links', 1, 'ok', ?)",
    normalizedUrl,
    address,
    `Post ${id}`,
    text ?? null,
  );

  return database.count("select id as n from items where normalized_url = ?", normalizedUrl);
}

export function oldRedditThread(
  instance: Readonly<Instance>,
  id: string,
  { text, reply, linkedUrl, postLink }: OldPost,
): number {
  const itemId = oldRedditItem(instance, id, text);
  const { database } = instance;

  database.exec(
    "insert into threads (item_id, source, generation, reported, linked_url, post_link) values (?, 'reddit', 0, 1, ?, ?)",
    itemId,
    linkedUrl ?? null,
    postLink ?? null,
  );

  if (reply !== undefined) {
    database.exec(
      "insert into thread_comments (item_id, source, generation, position, id, depth, kind, author, body, score, posted_at, eligible, by_author, kept) values (?, 'reddit', 0, 0, 'c1', 0, 'comment', 'replier', ?, 4, 1, 1, 0, 0)",
      itemId,
      reply,
    );
  }

  return itemId;
}
