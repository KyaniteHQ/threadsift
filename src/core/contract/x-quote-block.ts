import type { XQuoted } from "./x-wire.ts";

export const PART_SEPARATOR = "\n\n";

export const QUOTE_MARK = ">";

export const QUOTES_NOT_SAVED_NOTE = "Quoted posts were not saved.";

function xStamp(postedAt: number | null): string | null {
  if (postedAt === null) return null;
  const date = new Date(postedAt);
  if (!Number.isFinite(date.getTime())) return null;
  return date.toISOString().replace(/T(\d\d:\d\d):.*$/u, " $1 UTC");
}

export function quoteHeader(quote: Pick<XQuoted, "id" | "author" | "postedAt">): string {
  const stamp = xStamp(quote.postedAt);
  const time = stamp === null ? "" : ` · ${stamp}`;
  const handle = quote.author.replaceAll("_", String.raw`\_`);

  return `[@${handle}${time}](https://x.com/${quote.author}/status/${quote.id})`;
}
