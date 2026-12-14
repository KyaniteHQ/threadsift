import { xStamp } from "./reader-text.ts";

export const QUOTES_NOT_SAVED_NOTE = "Quoted posts were not saved.";

const HEADER = String.raw`> \[@[A-Za-z0-9_\\]+(?: · \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC)?\]\(https://x\.com/[A-Za-z0-9_]+/status/[0-9]+\)`;

const BLOCK_START = String.raw`(?:^|\n\n)`;

const HEADER_BLOCK = new RegExp(`${BLOCK_START}${HEADER}(?:\\n|$)`, "u");

const CUT_HEADER = new RegExp(`${BLOCK_START}> \\[@[^\\n]*$`, "u");

const LAST_NOTE = new RegExp(
  `${BLOCK_START}> ${QUOTES_NOT_SAVED_NOTE.replace(".", String.raw`\.`)}\\s*$`,
  "u",
);

export function quoteHeader(
  quote: Readonly<{ id: string; author: string; postedAt: number | null }>,
): string {
  const stamp = xStamp(quote.postedAt);
  const time = stamp ? ` · ${stamp.label}` : "";
  const handle = quote.author.replaceAll("_", String.raw`\_`);

  return `[@${handle}${time}](https://x.com/${quote.author}/status/${quote.id})`;
}

export function quoteChainStart(source: string, complete: boolean): number {
  const start =
    HEADER_BLOCK.exec(source) ?? (complete ? LAST_NOTE.exec(source) : CUT_HEADER.exec(source));

  return start?.index ?? source.length;
}
