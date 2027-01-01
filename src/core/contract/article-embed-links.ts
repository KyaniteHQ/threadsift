import { webUrlOf } from "./addresses.ts";
import { X_HOSTS, hostOf } from "./links.ts";
import { YOUTUBE_HOSTS } from "./share-addresses.ts";

const VIMEO_HOSTS: ReadonlySet<string> = new Set(["vimeo.com", "player.vimeo.com"]);

const PLAYLIST_PATH = "/embed/videoseries";
const YOUTUBE_ID = /^(?!live_stream$)[\w-]{11}$/u;
const YOUTUBE_PATH = /^\/(?:embed|v|watch)\/(?<id>[\w-]{11})\/?$/u;
const VIMEO_PATH = /^\/(?:video\/)?(?<id>\d+)\/?$/u;
const X_STATUS = /^\/(?<user>\w+)\/status\/(?<id>\d+)\/?$/u;

function youtube(host: string, path: string, query: (name: string) => string | null) {
  if (path === PLAYLIST_PATH) {
    const list = query("list");

    return list !== null && /^[\w-]+$/u.test(list)
      ? `https://www.youtube.com/playlist?list=${list}`
      : null;
  }

  const id =
    host === "youtu.be"
      ? path.slice(1)
      : (YOUTUBE_PATH.exec(path)?.groups?.["id"] ?? (path === "/watch" ? query("v") : null));

  return id !== null && YOUTUBE_ID.test(id) ? `https://www.youtube.com/watch?v=${id}` : null;
}

function vimeo(path: string): string | null {
  const id = VIMEO_PATH.exec(path)?.groups?.["id"];

  return id === undefined ? null : `https://vimeo.com/${id}`;
}

function xPost(path: string, query: (name: string) => string | null): string | null {
  const status = X_STATUS.exec(path)?.groups;
  const embedded = path === "/embed/Tweet.html" ? query("id") : null;

  if (status?.["user"] !== undefined) {
    return `https://x.com/${status["user"]}/status/${status["id"]}`;
  }

  return embedded !== null && /^\d+$/u.test(embedded) ? `https://x.com/i/status/${embedded}` : null;
}

export function embedLinkOf(address: string): string | null {
  const url = webUrlOf(address);

  if (url === null) return null;

  const host = hostOf(url.href);
  const { pathname, searchParams } = url;
  const query = (name: string): string | null => searchParams.get(name);

  if (YOUTUBE_HOSTS.has(host)) return youtube(host, pathname, query);

  if (VIMEO_HOSTS.has(host)) return vimeo(pathname);

  return X_HOSTS.has(host) || host === "platform.twitter.com" ? xPost(pathname, query) : null;
}
