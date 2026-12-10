import type { SavedXQuote } from "../../../core/contract/x-attribution.ts";
import { isXProfileImage } from "../../../core/contract/x-images.ts";
import { xDisplayName } from "../../../core/contract/x-wire.ts";
import type { XThreadValue } from "../../../core/contract/x-wire.ts";
import type { AuthorSource } from "../../thread/core/stored-thread.ts";
import type { JoinedPost } from "./x-joined-post.ts";

export function authorSources(
  root: XThreadValue["post"],
  quotes: JoinedPost["quotes"],
  replies: XThreadValue["replies"],
): ReadonlyArray<AuthorSource> {
  const sources = new Map<
    string,
    {
      handle: string;
      displayName: string | null;
      pictureSource: string | null;
      quotes: Array<SavedXQuote>;
    }
  >();
  for (const post of [root, ...quotes, ...replies]) {
    const handle = post.author.toLowerCase();
    const entry = sources.get(handle) ?? {
      handle,
      displayName: null,
      pictureSource: null,
      quotes: [],
    };
    entry.displayName ??= xDisplayName(post.displayName);
    if (post.profileImageUrl !== undefined && isXProfileImage(post.profileImageUrl)) {
      entry.pictureSource ??= post.profileImageUrl;
    }
    sources.set(handle, entry);
  }
  for (const { author, id, line, postedAt } of quotes) {
    sources.get(author.toLowerCase())?.quotes.push({ id, line, postedAt });
  }
  return [...sources.values()].filter(
    (entry) =>
      entry.displayName !== null || entry.pictureSource !== null || entry.quotes.length > 0,
  );
}
