import type { z } from "zod";

import { webUrlOf } from "./addresses.ts";
import type { BatchRequestSchema } from "./batch-wire.ts";
import { hex, utf8Length } from "./encoding.ts";
import { splitLines } from "./format.ts";
import type { ImportState, ImportWrite } from "./import-contract.ts";
import { BODY_LIMIT_BYTES } from "./limits.ts";
import { linksIn } from "./shared-link.ts";

const REDDIT_ORIGIN = "https://www.reddit.com";

const LINK_COLUMNS: ReadonlySet<string> = new Set(["permalink", "url"]);

const BYTE_ORDER_MARK = "\uFEFF";

export const WHOLE_LINK = /^https?:\/\/\S+$/iu;

const RELATIVE_PERMALINK = /^\/(?!\/)/u;

const CSV_FIELD = /(?:"(?<quoted>(?:[^"]|"")*)"|(?<bare>[^,\r\n]*))(?<end>,|\r\n|\r|\n|$)/uy;

const BOOKMARK = /<a\s[^<>]*\bhref="(?<address>[^"<>]*)"/giu;

const ESCAPED = /&(?:amp|lt|gt|quot|#39);/gu;

const PLAIN: ReadonlyMap<string, string> = new Map([
  ["&amp;", "&"],
  ["&lt;", "<"],
  ["&gt;", ">"],
  ["&quot;", '"'],
  ["&#39;", "'"],
]);

const NAME_PREFIX = "list-";

const NAME_DIGITS = 16;

type BatchRequest = z.input<typeof BatchRequestSchema>;

export type ImportRequest = Readonly<{
  links: BatchRequest["links"];
  import: Readonly<
    Pick<ImportWrite, "name" | "cursor"> &
      ({ previous: null } | { previous: string; previousUpdatedAt: number })
  >;
}>;

const encoder = new TextEncoder();

function bytesOf(value: Readonly<ImportRequest> | Readonly<{ url: string }>): number {
  return utf8Length(JSON.stringify(value));
}

function importRequest(
  links: ReadonlyArray<string>,
  name: string,
  cursor: number,
  previous: Readonly<ImportState> | null,
): ImportRequest {
  const moving = { name, cursor: String(cursor) };

  return {
    links: links.map((url) => ({ url })),
    import:
      previous === null
        ? { ...moving, previous: null }
        : { ...moving, previous: previous.cursor, previousUpdatedAt: previous.updatedAt },
  };
}

const ENVELOPE_BYTES = bytesOf(
  importRequest([], `${NAME_PREFIX}${"0".repeat(NAME_DIGITS)}`, Number.MAX_SAFE_INTEGER, {
    cursor: String(Number.MAX_SAFE_INTEGER),
    updatedAt: Number.MAX_SAFE_INTEGER,
  }),
);

function entryBytes(link: string): number {
  return bytesOf({ url: link }) + 1;
}

function fitsAlone(link: string): boolean {
  return ENVELOPE_BYTES + entryBytes(link) <= BODY_LIMIT_BYTES;
}

function* csvRecords(text: string): Generator<ReadonlyArray<string>> {
  let cells: Array<string> = [];
  let position = 0;

  while (position < text.length) {
    CSV_FIELD.lastIndex = position;

    const found = CSV_FIELD.exec(text);
    const groups = found?.groups;

    if (found === null || groups === undefined) break;

    cells.push(groups["quoted"]?.replaceAll('""', '"') ?? groups["bare"] ?? "");
    position = CSV_FIELD.lastIndex;

    if (groups["end"] !== ",") {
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

function columnAddresses(text: string): ReadonlyArray<string> | null {
  let column: number | null = null;
  const found: Array<string> = [];

  for (const cells of csvRecords(text)) {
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

function bookmarkedAddresses(text: string): ReadonlyArray<string> | null {
  const found = Array.from(text.matchAll(BOOKMARK), ({ groups }) =>
    (groups?.["address"] ?? "").replaceAll(ESCAPED, (escaped) => PLAIN.get(escaped) ?? escaped),
  );

  return found.length === 0 ? null : found;
}

export function linksOf(listed: string): ReadonlyArray<string> {
  const text = listed.startsWith(BYTE_ORDER_MARK) ? listed.slice(1) : listed;
  const addresses =
    bookmarkedAddresses(text) ??
    columnAddresses(text) ??
    splitLines(text).flatMap((line) => addressesIn(line));
  const links = addresses.flatMap((address) => webUrlOf(address)?.href ?? []);

  return [...new Set(links)].filter((link) => fitsAlone(link));
}

export async function importNameOf(links: ReadonlyArray<string>): Promise<string> {
  const bytes = encoder.encode(links.join("\n"));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));

  return `${NAME_PREFIX}${hex(digest).slice(0, NAME_DIGITS)}`;
}

export function doneOf(cursor: string | null): number {
  return cursor !== null && /^\d+$/u.test(cursor) ? Number(cursor) : 0;
}

export function nextBatch(
  links: ReadonlyArray<string>,
  from: number,
  name: string,
  previous: Readonly<ImportState> | null,
  most: number,
): ImportRequest {
  let end = from;
  let bytes = ENVELOPE_BYTES;

  for (const link of links.slice(from, from + most)) {
    bytes += entryBytes(link);

    if (end > from && bytes > BODY_LIMIT_BYTES) break;

    end += 1;
  }

  return importRequest(links.slice(from, end), name, end, previous);
}
