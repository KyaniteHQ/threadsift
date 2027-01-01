import type { Kind, Source } from "./item-contract.ts";

export const TOPIC_LABEL = "Topic";
export const TAGS_LABEL = "Tags";
export const KEY_POINTS_LABEL = "Key points";
export const FROM_COMMENTS_LABEL = "From the comments";
export const COMMENTS_TITLE = "Comments";
export const HIGHLIGHTS_TITLE = "Highlights";
export const NOTE_TITLE = "Note";
export const UNTITLED = "Untitled";
export const CONTEXT_LABEL = "Not shown";
export const STUB_TEXTS = {
  dropped: "This comment was removed, empty, from a bot or only a short agreement.",
  "not-saved": "The comment being replied to wasn’t saved.",
  "not-kept": "The digest didn’t keep this comment.",
  more: "Further replies weren’t saved.",
} as const;
export const NOT_FOUND =
  "The item’s text changed. This passage is missing or appears more than once.";

export const SECTION_TITLES: Readonly<Record<Kind, string>> = {
  "reddit-post": "Original post",
  "reddit-comment": "Saved comment",
  "x-post": "Original post",
  "github-repo": "README",
  article: "Article",
  link: "Page text",
};

export function handleOf(source: Source, author: string | null): string {
  if (author === null) return "";

  if (source === "reddit") return `u/${author}`;

  return source === "x" ? `@${author}` : author;
}

export const VIEW_ON_X = "View on X";
export function xStamp(postedAt: number | null): { iso: string; label: string } | null {
  if (postedAt === null) return null;
  const date = new Date(postedAt);
  if (!Number.isFinite(date.getTime())) return null;
  const iso = date.toISOString();
  return { iso, label: iso.replace(/T(\d\d:\d\d):.*$/u, " $1 UTC") };
}
