export const LOOPBACK_HOSTS = ["localhost", "127.0.0.1"] as const;

const LOOPBACK_SET: ReadonlySet<string> = new Set(LOOPBACK_HOSTS);

export function instanceOrigin(address: string): string | null {
  const url = URL.parse(address.trim());

  if (url === null || url.username !== "" || url.password !== "") return null;

  const isLocal = url.protocol === "http:" && LOOPBACK_SET.has(url.hostname);

  return url.protocol === "https:" || isLocal ? url.origin : null;
}

export function hostPattern(origin: string): string {
  const { protocol, hostname } = new URL(origin);

  return `${protocol}//${hostname}/*`;
}
