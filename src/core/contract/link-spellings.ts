import { REDDIT_HOSTS, X_HOSTS, isInRepository } from "./links.ts";
import { queryKey, videoIdOf } from "./share-addresses.ts";

const SPELLINGS_LENGTH = 12_000;
const PAIRS_MAX = 4;
const ESCAPE = /%[\da-f]{2}/giu;
const UNRESERVED = /^[\w.~-]$/u;
const FINAL_SLASH = /(?<=[^/])\/$/u;
const FILE_ENDING = /\.[a-z\d]{1,8}$/iu;
const WIKIPEDIA = /^(?<language>[a-z\d-]+)\.(?:m\.)?wikipedia\.org$/u;
const OWNER_AND_NAME = /^\/[^/]+\/[^/]+/u;

function canonicalEscapes(text: string): string {
  return text.replaceAll(ESCAPE, (escape) => {
    const character = String.fromCodePoint(Number.parseInt(escape.slice(1), 16));

    return UNRESERVED.test(character) ? character : escape.toUpperCase();
  });
}

function escapesOf(text: string): ReadonlyArray<string> {
  const canonical = canonicalEscapes(text);
  const lower = canonical.replaceAll(ESCAPE, (escape) => escape.toLowerCase());

  return [canonical, text, lower, canonical.replaceAll("~", "%7E"), lower.replaceAll("~", "%7e")];
}

function originsOf({ protocol, hostname, port }: Readonly<URL>): ReadonlyArray<string> {
  const language = WIKIPEDIA.exec(hostname)?.groups?.["language"];
  const family = [X_HOSTS, REDDIT_HOSTS].find((hosts) => hosts.has(hostname));
  const wikipedia =
    language === undefined ? null : [`${language}.wikipedia.org`, `${language}.m.wikipedia.org`];
  const hosts = wikipedia ?? [...(family ?? [hostname])];

  return port === ""
    ? ["https:", "http:"].flatMap((scheme) => hosts.map((host) => `${scheme}//${host}`))
    : hosts.map((host) => `${protocol}//${host}:${port}`);
}

function pathsOf({ href, pathname }: Readonly<URL>): ReadonlyArray<string> {
  const bare = pathname.replace(FINAL_SLASH, "");
  const isFixed = bare.endsWith("/") || FILE_ENDING.test(canonicalEscapes(bare));
  const written = isFixed ? [pathname] : [bare, `${bare}/`];

  return isInRepository(href)
    ? [
        ...written.map((path) => path.replace(OWNER_AND_NAME, (name) => name.toLowerCase())),
        ...written,
      ]
    : written;
}

type Pairs = ReadonlyArray<string>;

function ordersOf(pairs: Pairs): ReadonlyArray<Pairs> {
  const names = pairs.map((pair) => queryKey(pair));

  return pairs.length < 2
    ? [pairs]
    : pairs.flatMap((pair, at) =>
        names.indexOf(names[at] ?? "") === at
          ? ordersOf(pairs.toSpliced(at, 1)).map((rest) => [pair].concat(rest))
          : [],
      );
}

function sorted(pairs: Pairs): Pairs {
  return pairs.toSorted((one, other) => {
    const [first, second] = [queryKey(one), queryKey(other)];

    if (first === second) return 0;

    return first < second ? -1 : 1;
  });
}

function queriesOf(search: string): ReadonlyArray<string> {
  const pairs = search.slice(1).split("&");

  if (pairs.length < 2 || pairs.length > PAIRS_MAX) return [search];

  return [sorted(pairs), ...ordersOf(pairs)].map((order) => `?${order.join("&")}`);
}

function videoPaths(url: Readonly<URL>): ReadonlyArray<string> | null {
  const id = videoIdOf(url);

  return id === null ? null : [`/watch?v=${id}`, `/shorts/${id}`, `/shorts/${id}/`];
}

const YOUTUBE_ORIGINS = [
  "https://youtube.com",
  "http://youtube.com",
  "https://m.youtube.com",
  "http://m.youtube.com",
] as const;

export function pageOf(normalizedUrl: string): string {
  const url = new URL(normalizedUrl);
  const [video] = videoPaths(url) ?? [];

  if (video !== undefined) return `${YOUTUBE_ORIGINS[0]}${video}`;

  const [origin = ""] = originsOf(url);
  const [path = ""] = pathsOf(url);
  const [query = ""] = queriesOf(url.search);

  return `${origin}${canonicalEscapes(`${path}${query}${url.hash}`)}`;
}

export function spellingsOf(normalizedUrl: string): ReadonlyArray<string> {
  const url = new URL(normalizedUrl);
  const videos = videoPaths(url);

  if (videos !== null) {
    return YOUTUBE_ORIGINS.flatMap((origin) => videos.map((path) => `${origin}${path}`));
  }

  const origins = originsOf(url);
  const paths = pathsOf(url);
  const escapes = escapesOf(`${url.pathname}${url.search}${url.hash}`);
  const least = origins.length * paths.length * new Set(escapes).size * normalizedUrl.length;

  if (least > SPELLINGS_LENGTH) return [];

  const orders = queriesOf(url.search);
  const queries = least * orders.length > SPELLINGS_LENGTH ? [url.search] : orders;
  const rests = paths.flatMap((path) =>
    queries.flatMap((query) => escapesOf(`${path}${query}${url.hash}`)),
  );

  return [...new Set(origins.flatMap((origin) => rests.map((rest) => `${origin}${rest}`)))];
}
