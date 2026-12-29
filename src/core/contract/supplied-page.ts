import { z } from "zod";

import { utf8Length } from "./encoding.ts";
import { X_HOSTS, hostOf, isGitHubLink, isRedditLink, isShortLink } from "./links.ts";

export const PAGE_BYTES = 1_000_000;

export const PAGE_LINK_BYTES = 500_000;

export const PAGE_REFUSALS = [
  "unsupported-short",
  "unsupported-github",
  "unsupported-x",
  "unsupported-reddit",
] as const;
export type PageRefusal = (typeof PAGE_REFUSALS)[number];

export const SuppliedPageSchema = z.object({
  markdown: z.string(),
  title: z.string(),
  author: z.string().optional(),
  published: z.string().optional(),
});

export type SuppliedPage = Readonly<z.infer<typeof SuppliedPageSchema>>;

export function pageBytes(page: SuppliedPage): number {
  return utf8Length(JSON.stringify(page));
}

export function pageHostRefusal(absoluteUrl: string): PageRefusal | null {
  if (isGitHubLink(absoluteUrl)) return "unsupported-github";
  if (X_HOSTS.has(hostOf(absoluteUrl))) return "unsupported-x";
  return isRedditLink(absoluteUrl) ? "unsupported-reddit" : null;
}

export function pageRefusal(absoluteUrl: string): PageRefusal | null {
  return pageHostRefusal(absoluteUrl) ?? (isShortLink(absoluteUrl) ? "unsupported-short" : null);
}
