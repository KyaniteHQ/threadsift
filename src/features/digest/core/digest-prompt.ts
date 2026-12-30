import { AI_INPUT_BYTES } from "../../../core/contract/ai-contract.ts";
import { utf8Length } from "../../../core/contract/encoding.ts";
import { CATALOG_LIST_BYTES } from "../../catalog/core/catalog-budget.ts";
import type { CommentCandidate } from "../../item/core/thread-selection.ts";

export interface CatalogNames {
  readonly topics: ReadonlyArray<string>;
  readonly tags: ReadonlyArray<string>;
}

interface PromptItem {
  readonly title: string | null;
  readonly source: string;
  readonly postText: string | null;
}

interface CommentCounts {
  readonly eligible: number;
  readonly submitted: number;
  readonly omitted: number;
}

export type DigestPrompt =
  | {
      readonly kind: "ready";
      readonly input: string;
      readonly submitted: ReadonlyArray<string>;
      readonly counts: CommentCounts;
    }
  | { readonly kind: "too-large"; readonly fixedBytes: number };

interface SerialisedComment {
  readonly id: string;
  readonly json: string;
  readonly bytes: number;
}

const SEPARATOR_BYTES = 1;

const QUOTES_BYTES = 2;

export function digestPrompt(
  item: Readonly<PromptItem>,
  comments: ReadonlyArray<Readonly<CommentCandidate>>,
  catalog: Readonly<CatalogNames>,
  requestBytes: number,
): DigestPrompt {
  const selected: CatalogNames = { topics: fitNames(catalog.topics), tags: fitNames(catalog.tags) };
  const lists = JSON.stringify(selected);
  const catalogBytes = utf8Length(lists) + SEPARATOR_BYTES;
  const fixedBytes =
    requestBytes + catalogBytes + utf8Length(envelope(item, emptied(item.postText), []));

  if (fixedBytes > AI_INPUT_BYTES) return { kind: "too-large", fixedBytes };

  const records = comments.map((comment) => recordOf(comment));
  const room = AI_INPUT_BYTES - fixedBytes;
  const prefix = item.postText === null ? null : longestPrefix(item.postText, room);
  const kept = fill(records, room - (prefix === null ? 0 : contentBytes(prefix)));
  const input = `${lists}\n${envelope(item, prefix, kept)}`;

  return {
    kind: "ready",
    input,
    submitted: kept.map(({ id }) => id),
    counts: {
      eligible: records.length,
      submitted: kept.length,
      omitted: records.length - kept.length,
    },
  };
}

function emptied(text: string | null): string | null {
  return text === null ? null : "";
}

function envelope(
  item: Readonly<PromptItem>,
  postText: string | null,
  comments: ReadonlyArray<Readonly<SerialisedComment>>,
): string {
  const records = comments.map(({ json }) => json).join(",");

  return `{"title":${JSON.stringify(item.title)},"source":${JSON.stringify(item.source)},"postText":${JSON.stringify(postText)},"comments":[${records}]}`;
}

function recordOf({ id, parentId, body }: Readonly<CommentCandidate>): SerialisedComment {
  const json = JSON.stringify({ id, parentId, body });

  return { id, json, bytes: utf8Length(json) };
}

function fill(
  records: ReadonlyArray<Readonly<SerialisedComment>>,
  budget: number,
): ReadonlyArray<SerialisedComment> {
  const picked: Array<SerialisedComment> = [];
  let used = 0;

  for (const record of records) {
    const cost = record.bytes + (picked.length === 0 ? 0 : SEPARATOR_BYTES);
    if (used + cost > budget) continue;

    picked.push(record);
    used += cost;
  }

  return picked;
}

function jsonBytes(text: string): number {
  return utf8Length(JSON.stringify(text));
}

function contentBytes(text: string): number {
  return jsonBytes(text) - QUOTES_BYTES;
}

function longestPrefix(text: string, room: number): string {
  if (contentBytes(text) <= room) return text;

  let fits = 0;
  let over = Math.min(text.length, room + 1);

  while (over - fits > 1) {
    const middle = Math.floor((fits + over) / 2);

    if (contentBytes(text.slice(0, middle)) <= room) fits = middle;
    else over = middle;
  }

  return text.slice(0, fits).replace(/[\uD800-\uDBFF]$/u, "");
}

function fitNames(names: ReadonlyArray<string>): Array<string> {
  const selected: Array<string> = [];
  let bytes = 0;

  for (const name of names) {
    const cost = jsonBytes(name) + SEPARATOR_BYTES;

    if (bytes + cost > CATALOG_LIST_BYTES) break;
    selected.push(name);
    bytes += cost;
  }

  return selected;
}
