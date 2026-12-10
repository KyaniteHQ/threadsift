import { redditRefOf, statusIdOf } from "../../../core/contract/links.ts";
import type { RedditRef } from "../../../core/contract/links.ts";

export type ThreadSource =
  | { readonly kind: "reddit"; readonly ref: RedditRef }
  | { readonly kind: "x"; readonly statusId: string }
  | { readonly kind: "none" };

export function threadSourceOf(absoluteUrl: string): ThreadSource {
  const ref = redditRefOf(absoluteUrl);

  if (ref !== null) return { kind: "reddit", ref };

  const statusId = statusIdOf(absoluteUrl);

  return statusId === null ? { kind: "none" } : { kind: "x", statusId };
}
