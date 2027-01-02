import { isRefusedHost, withoutTrailingDot } from "./addresses.ts";
import { GITHUB_NON_OWNER_PATHS, GITHUB_READ_SECTIONS } from "./github-owners.ts";
import { SOURCE_OF_KIND } from "./item-contract.ts";
import type { Kind, Source } from "./item-contract.ts";
import {
  filteredQuery,
  queryKey,
  hasShareToken,
  youtubeAddress,
  VIDEO_HOSTS,
  YOUTUBE_HOSTS,
} from "./share-addresses.ts";

export interface Link {
  readonly normalizedUrl: string;
  readonly kind: Kind;
  readonly source: Source;
}

const TRACKING_PARAMS: ReadonlySet<string> = new Set([
  "fbclid",
  "gclid",
  "dclid",
  "msclkid",
  "mc_cid",
  "mc_eid",
  "igshid",
  "ref_src",
]);

export const GITHUB_HOST = "github.com";

export const X_HOSTS: ReadonlySet<string> = new Set(["x.com", "twitter.com"]);

export const REDDIT_HOSTS: ReadonlySet<string> = new Set([
  "reddit.com",
  "old.reddit.com",
  "new.reddit.com",
  "np.reddit.com",
]);

const X_ONLY_TRACKING_PARAMS: ReadonlySet<string> = new Set(["s", "t"]);

const SHORT_LINK_HOSTS: ReadonlySet<string> = new Set([
  "t.co",
  "bit.ly",
  "j.mp",
  "buff.ly",
  "tinyurl.com",
  "ow.ly",
  "lnkd.in",
  "dlvr.it",
  "is.gd",
  "goo.gl",
  "ift.tt",
  "rb.gy",
  "rebrand.ly",
  "trib.al",
  "a.co",
  "amzn.eu",
  "amzn.to",
  "apple.co",
  "nyti.ms",
  "spoti.fi",
  "wapo.st",
]);

const GITHUB_NAME = /^[\w.-]+$/u;
const GIT_SUFFIX = ".git";
const X_STATUS_PATH = /^\/(?:[^/]+|i\/web)\/status\/(\d+)(?:\/|$)/u;
const LEADING_ZEROS = /^0+(?=\d)/u;
export const REDDIT_PATH_PREFIXES: ReadonlySet<string> = new Set(["r", "user", "u"]);
const REDDIT_ID = /^[a-zA-Z\d]+$/u;
const REDDIT_SHARE_PATH = /^\/r\/[^/]+\/s\/[a-zA-Z\d]+\/?$/u;

export function isTrackingParam(pair: string, host: string): boolean {
  const key = queryKey(pair).toLowerCase();

  return (
    key.startsWith("utm_") ||
    TRACKING_PARAMS.has(key) ||
    (key === "si" && hasShareToken(host)) ||
    (X_HOSTS.has(host) && X_ONLY_TRACKING_PARAMS.has(key))
  );
}

const WWW_MIN_REST_LABELS = 2;

function startsAfterArtifact(labels: ReadonlyArray<string>, first: number): number {
  const isWww = labels[first] === "www" && labels.length - first - 1 >= WWW_MIN_REST_LABELS;
  const isMobile = labels[first] === "mobile" && X_HOSTS.has(labels.slice(first + 1).join("."));

  return isWww || isMobile ? first + 1 : first;
}

function canonicalHost(rawHost: string): string {
  const labels = withoutTrailingDot(rawHost).split(".");
  let first = 0;
  let next = startsAfterArtifact(labels, first);

  while (next !== first) {
    first = next;
    next = startsAfterArtifact(labels, first);
  }

  return labels.slice(first).join(".");
}

function untrackedQuery(url: Readonly<Pick<URL, "search" | "hostname">>): string {
  const host = canonicalHost(url.hostname);
  const kept = filteredQuery(url.search, (pair) => pair !== "" && !isTrackingParam(pair, host));
  return kept === "" ? "" : `?${kept}`;
}

export function withoutGitSuffix(name: string): string {
  let end = name.length;

  while (
    end > GIT_SUFFIX.length &&
    name.slice(end - GIT_SUFFIX.length, end).toLowerCase() === GIT_SUFFIX
  ) {
    end -= GIT_SUFFIX.length;
  }

  return name.slice(0, end);
}

export function segmentsOf(pathname: string): Array<string> {
  return pathname.split("/").filter((segment) => segment !== "");
}

interface RedditRef {
  readonly postId: string;
  readonly commentId: string | undefined;
}

function isRedditHost(host: string): boolean {
  return host === "reddit.com" || host.endsWith(".reddit.com");
}

function isRedditId(id: string | undefined): id is string {
  return id !== undefined && REDDIT_ID.test(id);
}

function redditRef(host: string, segments: ReadonlyArray<string>): RedditRef | null {
  if (host === "redd.it") {
    const [postId] = segments;

    return segments.length === 1 && isRedditId(postId)
      ? { postId: postId.toLowerCase(), commentId: undefined }
      : null;
  }

  const at = segments.indexOf("comments");
  const hasPrefix = at === 2 && REDDIT_PATH_PREFIXES.has(segments[0] ?? "");
  const postId = segments[at + 1];
  const commentId = segments[at + 3];

  if (
    !isRedditHost(host) ||
    !(at === 0 || hasPrefix) ||
    !isRedditId(postId) ||
    (commentId !== undefined && !isRedditId(commentId))
  ) {
    return null;
  }

  return { postId: postId.toLowerCase(), commentId: commentId?.toLowerCase() };
}

function redditLink({ postId, commentId }: Readonly<RedditRef>): Link {
  const post = `https://reddit.com/r/all/comments/${postId}/`;
  const kind = commentId === undefined ? "reddit-post" : "reddit-comment";
  const normalizedUrl = commentId === undefined ? post : `${post}_/${commentId}/`;

  return { normalizedUrl, kind, source: SOURCE_OF_KIND[kind] };
}

function namesRepository([owner = "", repo = ""]: ReadonlyArray<string>): boolean {
  return (
    GITHUB_NAME.test(owner) &&
    GITHUB_NAME.test(repo) &&
    !GITHUB_NON_OWNER_PATHS.has(owner.toLowerCase())
  );
}

function inReadSection([section = ""]: ReadonlyArray<string>): boolean {
  return GITHUB_READ_SECTIONS.has(section.toLowerCase());
}

const TEXT_FRAGMENT = ":~:";
const ROUTE = /^!|\//u;
const ROUTE_NAME = /[^/!]/u;

function hasRoutes(host: string): boolean {
  return (
    host !== GITHUB_HOST && !X_HOSTS.has(host) && !YOUTUBE_HOSTS.has(host) && !isRedditHost(host)
  );
}

function routeIn(host: string, hash: string): string {
  const [route = ""] = hash.slice(1).split(TEXT_FRAGMENT, 1);

  return hasRoutes(host) && ROUTE.test(route) && ROUTE_NAME.test(route) ? route : "";
}

function statusIdIn(host: string, pathname: string): string | null {
  const digits = X_HOSTS.has(host) ? X_STATUS_PATH.exec(pathname)?.[1] : undefined;

  return digits === undefined ? null : digits.replace(LEADING_ZEROS, "");
}

export function statusIdOf(absoluteUrl: string): string | null {
  const { hostname, pathname } = new URL(absoluteUrl);

  return statusIdIn(canonicalHost(hostname), pathname);
}

export function xNormalizedUrl(statusId: string): string {
  return `https://x.com/i/status/${statusId}`;
}

function xLink(statusId: string): Link {
  return {
    normalizedUrl: xNormalizedUrl(statusId),
    kind: "x-post",
    source: "x",
  };
}

function repositoryRootPath([owner = "", repo = ""]: ReadonlyArray<string>): string {
  return `/${owner}/${withoutGitSuffix(repo)}`.toLowerCase();
}

export function parseLink(absoluteUrl: string): Link {
  const url = new URL(absoluteUrl);
  const host = canonicalHost(url.hostname);
  url.hostname = host;
  url.username = "";
  url.password = "";
  url.hash = routeIn(host, url.hash);
  url.search = untrackedQuery(url);
  const segments = segmentsOf(url.pathname);
  const reddit = redditRef(host, segments);

  if (reddit !== null) {
    return redditLink(reddit);
  }

  const statusId = statusIdIn(host, url.pathname);

  if (statusId !== null) {
    return xLink(statusId);
  }

  const isNamePair = host === GITHUB_HOST && segments.length === 2 && namesRepository(segments);
  const kind = isNamePair && !inReadSection(segments) ? "github-repo" : "link";

  if (isNamePair) {
    url.pathname = repositoryRootPath(segments);
    url.search = "";
  } else if (YOUTUBE_HOSTS.has(host)) {
    url.href = youtubeAddress(url.href);
  }

  return { normalizedUrl: url.href, kind, source: SOURCE_OF_KIND[kind] };
}

export function keyWithoutRoute(absoluteUrl: string): string {
  const url = new URL(absoluteUrl);
  url.hash = "";

  return parseLink(url.href).normalizedUrl;
}

export function hostOf(absoluteUrl: string): string {
  return canonicalHost(new URL(absoluteUrl).hostname);
}

export function isRefusedLink(absoluteUrl: string): boolean {
  return isRefusedHost(new URL(absoluteUrl).hostname);
}

export function isShortLink(absoluteUrl: string): boolean {
  return SHORT_LINK_HOSTS.has(hostOf(absoluteUrl));
}

export function isRedditShareLink(absoluteUrl: string): boolean {
  return (
    hostOf(absoluteUrl) === "reddit.com" && REDDIT_SHARE_PATH.test(new URL(absoluteUrl).pathname)
  );
}

export function needsResolving(absoluteUrl: string): boolean {
  return isShortLink(absoluteUrl) || isRedditShareLink(absoluteUrl);
}

export function isGitHubLink(absoluteUrl: string): boolean {
  return hostOf(absoluteUrl) === GITHUB_HOST;
}

export function isInRepository(absoluteUrl: string): boolean {
  const segments = segmentsOf(new URL(absoluteUrl).pathname);

  return isGitHubLink(absoluteUrl) && segments.length > 2 && namesRepository(segments);
}

export function isInReadSection(absoluteUrl: string): boolean {
  return isGitHubLink(absoluteUrl) && inReadSection(segmentsOf(new URL(absoluteUrl).pathname));
}

export function isVideoLink(absoluteUrl: string): boolean {
  return VIDEO_HOSTS.has(hostOf(absoluteUrl));
}

export function isRedditLink(absoluteUrl: string): boolean {
  const host = hostOf(absoluteUrl);

  return host === "redd.it" || isRedditHost(host);
}

export function isRedditOrXLink(absoluteUrl: string): boolean {
  return isRedditLink(absoluteUrl) || X_HOSTS.has(hostOf(absoluteUrl));
}
