import { webUrlOf } from "./addresses.ts";
import { utf8Length } from "./encoding.ts";
import { splitLines } from "./format.ts";
import { BODY_LIMIT_BYTES } from "./limits.ts";
import { linksIn } from "./shared-link.ts";

const REDDIT_ORIGIN = "https://www.reddit.com";

const LINK_COLUMNS: ReadonlySet<string> = new Set(["permalink", "url"]);

const BYTE_ORDER_MARK = "\uFEFF";

const WHOLE_LINK = /^https?:\/\/\S+$/iu;

const RELATIVE_PERMALINK = /^\/(?!\/)/u;

const CSV_FIELDS = {
  ",": /(?:"(?<quoted>(?:[^"]|"")*)"|(?<bare>[^,\r\n]*))(?<end>,|\r\n|\r|\n|$)/uy,
  ";": /(?:"(?<quoted>(?:[^"]|"")*)"|(?<bare>[^;\r\n]*))(?<end>;|\r\n|\r|\n|$)/uy,
} as const;

type Separator = keyof typeof CSV_FIELDS;

const BOOKMARKS_FILE = /^\s*<!doctype netscape-bookmark-file-1>/iu;

const BOOKMARK = /<a\s[^<>]*\bhref="(?<address>[^"<>]*)"/giu;

const HTML_PAGE = /^\s*<(?:!doctype\s+html|html)\b/iu;

const ESCAPED = /&(?:amp|lt|gt|quot|#39);/gu;

const PLAIN: ReadonlyMap<string, string> = new Map([
  ["&amp;", "&"],
  ["&lt;", "<"],
  ["&gt;", ">"],
  ["&quot;", '"'],
  ["&#39;", "'"],
]);

export function batchOf(links: ReadonlyArray<string>) {
  return { links: links.map((url) => ({ url })) };
}

function* csvRecords(text: string, separator: Separator): Generator<ReadonlyArray<string>> {
  const field = CSV_FIELDS[separator];
  let cells: Array<string> = [];
  let position = 0;

  while (position < text.length) {
    field.lastIndex = position;

    const found = field.exec(text);
    const groups = found?.groups;

    if (found === null || groups === undefined) break;

    cells.push(groups["quoted"]?.replaceAll('""', '"') ?? groups["bare"] ?? "");
    position = field.lastIndex;

    if (groups["end"] !== separator) {
      yield cells;
      cells = [];
    }
  }

  if (cells.length > 0) yield cells;
}

function addressesIn(field: string): ReadonlyArray<string> {
  const trimmed = field.trim();
  const found = linksIn(trimmed);

  return found.length === 1 && WHOLE_LINK.test(trimmed) ? [trimmed] : found;
}

function permalinksIn(field: string): ReadonlyArray<string> {
  const trimmed = field.trim();

  return RELATIVE_PERMALINK.test(trimmed) ? [REDDIT_ORIGIN + trimmed] : addressesIn(trimmed);
}

function columnAddresses(text: string, separator: Separator): ReadonlyArray<string> | null {
  let column: number | null = null;
  const found: Array<string> = [];

  for (const cells of csvRecords(text, separator)) {
    if (cells.every((cell) => cell.trim() === "")) continue;

    if (column === null) {
      column = cells.findIndex((cell) => LINK_COLUMNS.has(cell.trim().toLowerCase()));

      if (column < 0) return null;
    } else {
      found.push(...permalinksIn(cells[column] ?? ""));
    }
  }

  return column === null ? null : found;
}

function unescaped(address: string): string {
  return address.replaceAll(ESCAPED, (escaped) => PLAIN.get(escaped) ?? escaped);
}

function writtenAddresses(text: string): ReadonlyArray<string> {
  const found = splitLines(text).flatMap((line) => addressesIn(line));

  return HTML_PAGE.test(text) ? found.map((address) => unescaped(address)) : found;
}

function bookmarkedAddresses(text: string): ReadonlyArray<string> | null {
  if (!BOOKMARKS_FILE.test(text)) return null;

  return Array.from(text.matchAll(BOOKMARK), ({ groups }) => unescaped(groups?.["address"] ?? ""));
}

export function linksOf(listed: string): ReadonlyArray<string> {
  const text = listed.startsWith(BYTE_ORDER_MARK) ? listed.slice(1) : listed;
  const addresses =
    bookmarkedAddresses(text) ??
    columnAddresses(text, ",") ??
    columnAddresses(text, ";") ??
    writtenAddresses(text);
  const links = addresses.flatMap((address) => webUrlOf(address)?.href ?? []);

  return [...new Set(links)];
}

export function nextBatch(links: ReadonlyArray<string>, most: number): ReadonlyArray<string> {
  let batch: ReadonlyArray<string> = [];

  for (const link of links.slice(0, most)) {
    const longer = [...batch, link];

    if (utf8Length(JSON.stringify(batchOf(longer))) > BODY_LIMIT_BYTES) break;

    batch = longer;
  }

  return batch;
}
