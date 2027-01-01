import { REDDIT_PATH_PREFIXES, parseLink, segmentsOf, withoutGitSuffix } from "./links.ts";
import type { Link } from "./links.ts";

export interface LinkPlace extends Link {
  readonly originalUrl: string;
  readonly community: string | null;
}

export function spellingOf({
  normalizedUrl,
  originalUrl,
}: Readonly<Pick<LinkPlace, "normalizedUrl" | "originalUrl">>): string {
  return URL.canParse(originalUrl) &&
    parseLink(originalUrl).normalizedUrl === parseLink(normalizedUrl).normalizedUrl
    ? originalUrl
    : normalizedUrl;
}

export function communityName(community: string): string {
  return `r/${community}`;
}

export function communityOf({
  source,
  originalUrl,
  community,
}: Readonly<Pick<LinkPlace, "source" | "originalUrl" | "community">>): string | null {
  if (community !== null) return communityName(community);
  if (source !== "reddit" || !URL.canParse(originalUrl)) return null;

  const [first = "", second = ""] = segmentsOf(new URL(originalUrl).pathname);

  if (second === "" || !REDDIT_PATH_PREFIXES.has(first)) return null;

  return first === "r" ? communityName(second) : `u/${second}`;
}

export function whereOf(link: Readonly<LinkPlace>): string {
  const { kind, normalizedUrl, originalUrl } = link;
  const community = communityOf(link);

  if (community !== null) return community;

  const { host } = new URL(normalizedUrl);

  const [first = "", second = ""] = segmentsOf(
    new URL(spellingOf({ normalizedUrl, originalUrl })).pathname,
  );

  if (kind === "x-post" && first !== "i") {
    return `@${first}`;
  }

  if (kind === "github-repo") {
    return `${first}/${withoutGitSuffix(second)}`;
  }

  return host;
}

const SCHEME_AND_WWW = /^https?:\/\/(?:www\.)?/u;

export function shownUrl(url: string): string {
  return url.replace(SCHEME_AND_WWW, "");
}

export type Audience = "owner" | "public";

export function itemAddressFor(address: string, audience: Audience): string {
  const url = new URL(address);
  if (audience === "owner" && url.username === "" && url.password === "") return address;
  url.username = "";
  url.password = "";
  if (audience === "public") {
    url.search = "";
    url.hash = "";
  }
  return url.href;
}
