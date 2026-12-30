import { parseLink } from "../src/core/contract/links.ts";
import type { Instance } from "./instance.ts";

export const redditAddressOf = (id: string) =>
  `https://www.reddit.com/r/links/comments/${id}/a_post/`;

export function redditItem({ database }: Readonly<Instance>, id: string): number {
  const address = redditAddressOf(id);
  const { normalizedUrl } = parseLink(address);

  database.exec(
    "insert into items (source, kind, normalized_url, original_url, saved_at, title, author, community, fetched_at, fetch_result) values ('reddit', 'reddit-post', ?, ?, 1, ?, 'poster', 'links', 1, 'ok')",
    normalizedUrl,
    address,
    `Post ${id}`,
  );

  return database.count("select id as n from items where normalized_url = ?", normalizedUrl);
}
