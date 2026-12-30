import assert from "node:assert/strict";

import { ExportStatusSchema } from "../src/core/contract/export-contract.ts";
import { INLINE_TEXT_BYTES } from "../src/core/contract/limits.ts";
import { NoteResponseSchema } from "../src/core/contract/note-contract.ts";
import { outcomesOf, storedItems } from "./batch-fixtures.ts";
import { movedToFile } from "./file-store-fixtures.ts";
import type { Instance } from "./instance.ts";
import { SETTLE_DEADLINE_MS, inOrder, pasteInOrder, until } from "./library-fixtures.ts";
import { highlightPath, keepPassage, notePassage, textHolding } from "./passage-fixtures.ts";
import { entriesOf, manifestOf } from "./zip-fixtures.ts";

const MARKED_PASSAGE = "quartz seam";

const LONG_LINE = "A long line of post text that fills the file stored beside the Item.\n\n";

export const NOTE_BODY = "A note to bring back: 50% of $5! #reading %%hidden%% ==marked==";

interface LibraryCounts {
  readonly inlineText: number;
  readonly linkOnly?: number;
  readonly fileText: number;
}

export const EXPORT_LIBRARY = {
  inlineText: 3,
  linkOnly: 42,
  fileText: 5,
} as const satisfies LibraryCounts;

export interface SavedLibrary {
  readonly ids: ReadonlyArray<number>;
  readonly textedIds: ReadonlyArray<number>;
  readonly longTexts: ReadonlyMap<number, string>;
  readonly highlightedId: number;
}

const xLink = (at: number): string => `https://x.com/someone/status/${String(3_700_000_000 + at)}`;

function longPostText(slug: string): string {
  const lines = Math.ceil((INLINE_TEXT_BYTES + 100_000) / LONG_LINE.length);

  return `${textHolding(MARKED_PASSAGE)}\n\n${slug}\n\n${LONG_LINE.repeat(lines)}`;
}

export function firstLongText(library: SavedLibrary) {
  const [first] = library.longTexts;

  assert.ok(first !== undefined, "the library holds an Item with a post text file");

  const [id, text] = first;

  return { id, text };
}

const pastedTexts = (instance: Instance, count: number, first: number) =>
  pasteInOrder(
    instance,
    Array.from({ length: count }, (_, offset) => {
      const at = first + offset;
      const slug = `item-${String(at)}`;

      return [
        slug,
        {
          title: `Title of ${slug}`,
          topic: at % 2 === 0 ? "Databases" : "Networks",
          tags: [at % 3 === 0 ? "alpha" : "beta"],
          postText: textHolding(MARKED_PASSAGE),
        },
      ] as const;
    }),
  );

async function linkedItems(instance: Instance, count: number): Promise<ReadonlyArray<number>> {
  if (count === 0) return [];

  const links = Array.from({ length: count }, (_, at) => ({ url: xLink(at) }));
  const last = storedItems(instance).at(-1)?.id;
  const answer = await instance.send("POST", "/api/v1/items/batch", { links });

  assert.equal(answer.status, 200, answer.body);

  assert.deepEqual(
    outcomesOf(answer),
    links.map(() => "added"),
  );

  return storedItems(instance, last).map(({ id }) => id);
}

export async function savedNote(instance: Instance, id: number, body: string): Promise<void> {
  const { note } = await instance.detail(id);

  await instance.read("PUT", `/api/items/${String(id)}/note`, NoteResponseSchema, {
    body,
    revision: note.revision,
  });
}

export async function savedLibrary(
  instance: Instance,
  { inlineText, linkOnly = 0, fileText }: LibraryCounts,
): Promise<SavedLibrary> {
  const inline = await pastedTexts(instance, inlineText, 0);
  const links = await linkedItems(instance, linkOnly);
  const filed = await pastedTexts(instance, fileText, inlineText);
  const [highlightedId] = inline;

  assert.ok(highlightedId !== undefined, "the library holds an Item with an inline post text");

  const highlightId = await keepPassage(instance, highlightedId, MARKED_PASSAGE);

  await notePassage(instance, highlightPath(highlightedId, highlightId), "A remark on the seam");

  await savedNote(instance, highlightedId, NOTE_BODY);

  const longTexts = new Map(filed.map((id) => [id, longPostText(`item-${String(id)}`)] as const));

  await inOrder([...longTexts], ([id, text]) => movedToFile(instance, id, text));

  return {
    ids: [...inline, ...links, ...filed],
    textedIds: [...inline, ...filed],
    longTexts,
    highlightedId,
  };
}

export const stoppedExport = (instance: Instance, deadlineMs = SETTLE_DEADLINE_MS) =>
  until(
    "the Export has stopped running",
    () => instance.read("GET", "/api/export", ExportStatusSchema),
    ({ state }) => state !== "running",
    deadlineMs,
  );

export async function readyExport(instance: Instance, deadlineMs = SETTLE_DEADLINE_MS) {
  assert.equal((await instance.send("POST", "/api/export")).status, 202);

  const status = await stoppedExport(instance, deadlineMs);

  assert.ok(status.state === "ready", JSON.stringify(status));

  return { id: status.id, status };
}

export async function downloadedZip(instance: Instance, id: number): Promise<Uint8Array> {
  const { head, get, bytes } = await instance.headThenGet(`/api/export/${String(id)}/download`);

  assert.deepEqual([head.status, get.status], [200, 200]);

  return bytes;
}

export async function downloadedManifest(instance: Instance, id: number) {
  return manifestOf(await entriesOf(await downloadedZip(instance, id)));
}

export async function exportedZip(instance: Instance): Promise<Uint8Array> {
  const { id } = await readyExport(instance);

  return downloadedZip(instance, id);
}
