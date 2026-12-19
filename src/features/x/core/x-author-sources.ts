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
    { handle: string; displayName: string | null; pictureSource: string | null }
  >();
  for (const post of [root, ...quotes, ...replies]) {
    const handle = post.author.toLowerCase();
    const entry = sources.get(handle) ?? { handle, displayName: null, pictureSource: null };
    entry.displayName ??= xDisplayName(post.displayName);
    if (post.profileImageUrl !== undefined && isXProfileImage(post.profileImageUrl)) {
      entry.pictureSource ??= post.profileImageUrl;
    }
    sources.set(handle, entry);
  }
  return [...sources.values()].filter(
    (entry) => entry.displayName !== null || entry.pictureSource !== null,
  );
}
