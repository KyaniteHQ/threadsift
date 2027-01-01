const HTML_TYPES: ReadonlySet<string> = new Set(["text/html", "application/xhtml+xml"]);
const CHARSET = /;\s*charset\s*=\s*"?(?<label>[^";\s]+)/iu;
const META_CHARSET = /<meta\s[^>]*?charset\s*=\s*["']?(?<label>(?!utf-?16)[^"'\s;/>]+)/iu;
const META_SCAN = 1024;
const UNDECODED = "\uFFFD";

export function mediaTypeOf(contentType: string | null): string {
  const [mediaType = ""] = (contentType ?? "").split(";");

  return mediaType.trim().toLowerCase();
}

export function isHtmlType(contentType: string | null): boolean {
  return HTML_TYPES.has(mediaTypeOf(contentType));
}

function decoderOf(label: string): TextDecoder {
  try {
    return new TextDecoder(label);
  } catch {
    return new TextDecoder("utf-8");
  }
}

export function bodyText(contentType: string | null, bytes: Uint8Array): string {
  const sent = CHARSET.exec(contentType ?? "")?.groups?.["label"];
  const text = decoderOf(sent ?? "utf8").decode(bytes);

  if (sent !== undefined || !isHtmlType(contentType) || !text.includes(UNDECODED)) return text;

  const declared = META_CHARSET.exec(text.slice(0, META_SCAN))?.groups?.["label"];

  return declared === undefined ? text : decoderOf(declared).decode(bytes);
}
