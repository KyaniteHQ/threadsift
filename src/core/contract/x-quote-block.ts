import { xStamp } from "./reader-text.ts";
import type { XQuoted } from "./x-wire.ts";

export const PART_SEPARATOR = "\n\n";

export const QUOTE_MARK = ">";

export const QUOTES_NOT_SAVED_NOTE = "Quoted posts were not saved.";

export function quoteHeader(quote: Pick<XQuoted, "id" | "author" | "postedAt">): string {
  const stamp = xStamp(quote.postedAt);
  const time = stamp ? ` · ${stamp.label}` : "";
  const handle = quote.author.replaceAll("_", String.raw`\_`);

  return `[@${handle}${time}](https://x.com/${quote.author}/status/${quote.id})`;
}
