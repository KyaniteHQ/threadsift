export const YOUTUBE_HOSTS: ReadonlySet<string> = new Set([
  "youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
  "youtube-nocookie.com",
]);

export const VIDEO_HOSTS: ReadonlySet<string> = new Set([...YOUTUBE_HOSTS, "vimeo.com"]);

export function hasShareToken(host: string): boolean {
  return YOUTUBE_HOSTS.has(host) || host === "open.spotify.com" || host === "spotify.com";
}

function isWatchHost(hostname: string): boolean {
  return hostname === "youtube.com" || hostname === "m.youtube.com";
}

function videoId({
  hostname,
  pathname,
  search,
}: Readonly<Pick<URL, "hostname" | "pathname" | "search">>): string | null {
  if (hostname === "youtu.be") return /^\/([\w-]+)$/u.exec(pathname)?.[1] ?? null;

  if (isWatchHost(hostname) && pathname === "/watch") {
    const id = new URLSearchParams(search).get("v");

    if (id !== null && /^[\w-]+$/u.test(id)) return id;
  }

  return null;
}

const SHORTS = /^\/shorts\/(?<id>[\w-]+)\/?$/u;

export function videoIdOf(url: Readonly<Pick<URL, "hostname" | "pathname" | "search">>) {
  const shorts = isWatchHost(url.hostname) ? SHORTS.exec(url.pathname) : null;

  return videoId(url) ?? shorts?.groups?.["id"] ?? null;
}

export function queryKey(pair: string): string {
  return new URLSearchParams(pair).keys().next().value ?? "";
}

export function filteredQuery(search: string, keep: (pair: string) => boolean): string {
  return search
    .slice(1)
    .split("&")
    .filter((pair) => keep(pair))
    .join("&");
}

export function youtubeAddress(address: string): string {
  const url = new URL(address);
  let id = videoId(url);

  if (id === null) {
    url.search = filteredQuery(url.search, (pair) => {
      const key = queryKey(pair);
      return key !== "t" && (key !== "list" || url.pathname === "/playlist");
    });
    id = videoId(url);
  }

  if (id !== null) {
    url.hostname = "youtube.com";
    url.pathname = "/watch";
    url.search = `?v=${id}`;
  }
  return url.href;
}

export function storedAddressPaths(normalizedUrl: string): ReadonlyArray<string> {
  const url = new URL(normalizedUrl);

  if (!YOUTUBE_HOSTS.has(url.hostname)) return [];

  const namesVideo = videoId(url) !== null;
  url.search = "";
  const paths = [url.href];

  if (namesVideo) {
    url.hostname = "m.youtube.com";
    paths.push(url.href);
  }

  return paths;
}
