import { FileRefused, parseFileKey } from "../../../core/contract/file-keys.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { readWithin } from "../../../core/kernel/capped.ts";
import { loggable, report } from "../../../core/kernel/failure-log.ts";
import { items } from "../../../core/schema/schema.ts";
import type { ItemRow } from "../../../core/schema/schema.ts";
import { resolvedFile } from "../../../core/stored-files/item-file-objects.ts";

export const POST_TEXT_FILE = {
  postTextKey: items.postTextKey,
  textLocation: resolvedFile(items.postTextKey).as("text_location"),
};

type Loss = "refused-key" | "foreign-key" | "refused-file" | "missing";

type PostTextRead =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "over" }
  | { readonly kind: "lost"; readonly reason: Loss };

function unavailable(itemId: number, key: string, reason: Loss): PostTextRead {
  report("post-text-unavailable", { itemId, reason, key: loggable(key) });

  return { kind: "lost", reason };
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

type StoredText = Readonly<
  Pick<ItemRow, "postText" | "postTextKey"> & { textLocation: string | null }
>;

export async function postTextOrGone(
  files: JobPorts["files"],
  itemId: number,
  { postText, postTextKey, textLocation }: StoredText,
): Promise<{ readonly postText: string | null; readonly textGone: boolean }> {
  if (postTextKey === null) return { postText, textGone: false };

  const read = await readPostTextWithin(
    files,
    itemId,
    postTextKey,
    Number.POSITIVE_INFINITY,
    textLocation,
  );

  return {
    postText: read.kind === "text" ? read.text : null,
    textGone: read.kind === "lost" && read.reason === "missing" && textLocation !== null,
  };
}

export function postTextOf(
  files: JobPorts["files"],
  itemId: number,
  { postText, postTextKey, textLocation }: StoredText,
): Promise<string | null> {
  return postTextKey === null
    ? Promise.resolve(postText)
    : readPostText(files, itemId, postTextKey, textLocation);
}
