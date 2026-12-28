const TOPIC_PATH = /^\/topics\/([^/]+)$/u;

const DOTS_ONLY = /^~*\.+$/u;

const ESCAPED_DOTS = /^~+\.+$/u;

function topicSegment(key: string): string {
  return DOTS_ONLY.test(key) ? `~${key}` : key;
}

export function topicKeyOfSegment(segment: string): string {
  return ESCAPED_DOTS.test(segment) ? segment.slice(1) : segment;
}

export function topicApiPath(key: string): string {
  return `/api/topics/${encodeURIComponent(topicSegment(key))}`;
}

export function topicPath(key: string): string {
  return `/topics/${encodeURIComponent(topicSegment(key)).replaceAll(".", "%2E")}`;
}

function decodedSegment(encoded: string): string | null {
  try {
    return decodeURIComponent(encoded);
  } catch {
    return null;
  }
}

export function topicKeyOf(pathname: string): string | null {
  const [, encoded] = TOPIC_PATH.exec(pathname) ?? [];

  if (encoded === undefined) return null;

  const segment = decodedSegment(encoded);

  return segment === null ? null : topicKeyOfSegment(segment);
}
