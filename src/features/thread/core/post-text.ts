import { sql } from "drizzle-orm";

import { FileRefused, parseFileKey } from "../../../core/contract/file-keys.ts";
import { QUOTES_NOT_SAVED_NOTE } from "../../../core/contract/x-quote-block.ts";
import { readWithin } from "../../../core/kernel/capped.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import { resolvedFile } from "../../../core/kernel/item-file-objects.ts";
import type { JobPorts } from "../../../core/kernel/job-outcome.ts";
import { items, searchParts, xPosts } from "../../../core/kernel/schema.ts";

export const POST_TEXT_FILE = {
  postTextKey: items.postTextKey,
  textLocation: resolvedFile(items.postTextKey).as("text_location"),
};

const POST_TEXT_PART = sql`from ${searchParts} where ${searchParts.itemId} = ${items.id} and ${searchParts.kind} = 'post-text'`;

export const HAS_POST_TEXT = sql<boolean>`exists (select 1 ${POST_TEXT_PART})`;

export const POST_TEXT_HEAD = sql<
  string | null
>`coalesce(${items.postText}, (select ${searchParts.body} ${POST_TEXT_PART} order by ${searchParts.id} limit 1))`;

const PART_SEPARATOR = "\n\n";

const QUOTES_NOT_SAVED = `${PART_SEPARATOR}> ${QUOTES_NOT_SAVED_NOTE}`;

const QUOTED_START = sql`(select min(${xPosts.start}) from ${xPosts} where ${xPosts.itemId} = ${items.id} and ${xPosts.role} = 'quoted')`;

const QUOTES_NOT_SAVED_START = sql`(select own.start + own.length from ${xPosts} as own where own.item_id = ${items.id} and own.role = 'post' and substr(${POST_TEXT_HEAD}, own.start + own.length + 1, ${QUOTES_NOT_SAVED.length}) = ${QUOTES_NOT_SAVED} and not exists (select 1 from ${xPosts} as part where part.item_id = own.item_id and part.start = own.start + own.length + ${PART_SEPARATOR.length}))`;

export const QUOTE_CHAIN_START = sql<
  number | null
>`coalesce(${QUOTED_START}, ${QUOTES_NOT_SAVED_START})`;

type PostTextRead =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "over" }
  | { readonly kind: "lost" };

function unavailable(itemId: number, key: string, reason: string): PostTextRead {
  report("post-text-unavailable", { itemId, reason, key });

  return { kind: "lost" };
}

async function textOf(stream: ReadableStream<Uint8Array>, limit: number): Promise<PostTextRead> {
  const bytes = await readWithin(stream, limit);

  return bytes === null
    ? { kind: "over" }
    : { kind: "text", text: new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes) };
}

export async function readPostTextWithin(
  files: JobPorts["files"],
  itemId: number,
  key: string,
  limit: number,
  captured: string | null,
): Promise<PostTextRead> {
  const parsed = parseFileKey(key);

  if (parsed === null) {
    return unavailable(itemId, key, "refused-key");
  }

  if (parsed.itemId !== String(itemId)) {
    return unavailable(itemId, key, "foreign-key");
  }

  let stream: ReadableStream<Uint8Array> | null;

  try {
    stream = captured === null ? null : await files.get(captured);
  } catch (error) {
    if (error instanceof FileRefused) {
      return unavailable(itemId, key, "refused-file");
    }

    throw error;
  }

  if (stream === null) {
    return unavailable(itemId, key, "missing");
  }

  return textOf(stream, limit);
}

export async function readPostText(
  files: JobPorts["files"],
  itemId: number,
  key: string,
  captured: string | null,
): Promise<string | null> {
  const read = await readPostTextWithin(files, itemId, key, Number.POSITIVE_INFINITY, captured);

  return read.kind === "text" ? read.text : null;
}

export function postTextOf(
  files: JobPorts["files"],
  itemId: number,
  {
    postText,
    postTextKey,
    textLocation,
  }: Readonly<{
    postText: string | null;
    postTextKey: string | null;
    textLocation: string | null;
  }>,
): Promise<string | null> {
  return postTextKey === null
    ? Promise.resolve(postText)
    : readPostText(files, itemId, postTextKey, textLocation);
}
