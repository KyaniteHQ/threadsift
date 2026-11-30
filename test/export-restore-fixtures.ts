import assert from "node:assert/strict";

import { BatchResponseSchema } from "../src/core/contract/batch-wire.ts";
import { ExportStatusSchema, StartedExportSchema } from "../src/core/contract/export-contract.ts";
import { INLINE_TEXT_BYTES } from "../src/core/contract/limits.ts";
import { NoteResponseSchema } from "../src/core/contract/note-contract.ts";
import { placePostText } from "../src/features/thread/core/post-text-files.ts";
import { bytesOfKey, exportKeys, itemTextAt, postTextKey } from "./file-store-fixtures.ts";
import type { Instance } from "./instance.ts";
import { pasteInOrder, until, inOrder } from "./library-fixtures.ts";
import { keepPassage, textHolding } from "./lost-highlight-fixtures.ts";
import { directoryOf, entriesOf, manifestOf } from "./zip-fixtures.ts";

export const MARKED_PASSAGE = "quartz seam";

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
  readonly ids: readonly number[];
  readonly textedIds: readonly number[];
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

async function movedToFile(instance: Instance, id: number, text: string): Promise<void> {
  const { columns } = await placePostText(
    instance.core,
    { itemId: id, attemptKey: postTextKey(id) },
    text,
  );

  const key = columns?.postTextKey;

  assert.ok(key !== null && key !== undefined, "the text is placed in a file");
  itemTextAt(instance, id, key);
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

async function linkedItems(instance: Instance, count: number): Promise<readonly number[]> {
  if (count === 0) return [];

  const links = Array.from({ length: count }, (_, at) => ({ url: xLink(at) }));
  const answer = await instance.send("POST", "/api/items/batch", { links });

  assert.equal(answer.status, 200, answer.body);

  return BatchResponseSchema.parse(JSON.parse(answer.body)).results.map((result) => {
    assert.ok("item" in result, "a link of the batch is saved");

    return result.item.id;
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
  await keepPassage(instance, highlightedId, MARKED_PASSAGE);

  const { note } = await instance.detail(highlightedId);

  await instance.read("PUT", `/api/items/${String(highlightedId)}/note`, NoteResponseSchema, {
    body: NOTE_BODY,
    revision: note.revision,
  });

  const longTexts = new Map(filed.map((id) => [id, longPostText(`item-${String(id)}`)] as const));

  await inOrder([...longTexts], ([id, text]) => movedToFile(instance, id, text));

  return {
    ids: [...inline, ...links, ...filed],
    textedIds: [...inline, ...filed],
    longTexts,
    highlightedId,
  };
}

export async function readyExport(instance: Instance) {
  const started = await instance.read("POST", "/api/export", StartedExportSchema);

  const status = await until(
    "the Export has stopped running",
    () => instance.read("GET", "/api/export", ExportStatusSchema),
    ({ state }) => state !== "running",
  );

  assert.equal(status.state, "ready");

  return { id: started.id, status };
}

export async function downloadedZip(instance: Instance, id: number): Promise<Uint8Array> {
  const download = await instance.request(`/api/export/${String(id)}/download`);

  assert.equal(download.status, 200);

  return new Uint8Array(await download.arrayBuffer());
}

export async function downloadedManifest(instance: Instance, id: number) {
  return manifestOf(await entriesOf(await downloadedZip(instance, id)));
}

export async function exportedZip(instance: Instance): Promise<Uint8Array> {
  const { id } = await readyExport(instance);

  return downloadedZip(instance, id);
}

export async function exportWithPostText(instance: Instance, postKey: string, textBytes: number) {
  await instance.core.files.put(postKey, new TextEncoder().encode("x".repeat(textBytes)));

  const ready = await readyExport(instance);
  const zip = await downloadedZip(instance, ready.id);

  return { zip, slices: await sliceEntries(instance, ready.id, zip) };
}

const PIECE_NAME = /\/(part|dir|tail)-(\d+)/u;

export async function exportPieces(instance: Instance, id: number) {
  const pieces = (await exportKeys(instance, id))
    .map((key) => {
      const [, stem = "", number = ""] = PIECE_NAME.exec(key) ?? [];

      return { key, stem, number: Number(number) };
    })
    .toSorted((left, right) => left.number - right.number);

  const keysOf = (stem: "part" | "dir" | "tail") =>
    pieces.filter((piece) => piece.stem === stem).map(({ key }) => key);

  return { parts: keysOf("part"), directories: keysOf("dir"), tails: keysOf("tail") };
}

export interface SliceEntry {
  readonly name: string;
  readonly size: number;
}

export async function sliceEntries(
  instance: Instance,
  id: number,
  zip: Uint8Array,
): Promise<readonly (readonly SliceEntry[])[]> {
  const { parts } = await exportPieces(instance, id);

  const lengths = await Promise.all(
    parts.map(async (key) => (await bytesOfKey(instance, key)).length),
  );
  let start = 0;
  const bounds = lengths.map((length) => {
    const bound = { start, end: start + length };

    start = bound.end;

    return bound;
  });
  const { entries } = await directoryOf(zip);

  return bounds.map((bound) =>
    entries
      .filter(
        ({ headerOffset, name }) =>
          headerOffset >= bound.start &&
          headerOffset < bound.end &&
          !name.endsWith("/threadsift.json"),
      )
      .map(({ name, size }) => ({ name, size })),
  );
}

export const sizeSum = (entries: readonly SliceEntry[]) =>
  entries.reduce((total, { size }) => total + size, 0);

export const isEntry = (entry: SliceEntry | undefined, pattern: RegExp) =>
  entry !== undefined && pattern.test(entry.name);

export function firstTwo(slices: readonly (readonly SliceEntry[])[]) {
  const [first, second] = slices;

  assert.ok(first !== undefined && second !== undefined, "the Export holds two slices");

  return { first, second };
}

export function assertWithinCap(slice: readonly SliceEntry[], cap: number, label: string) {
  const [head, ...rest] = slice;

  assert.ok(head !== undefined, `${label} holds an entry`);

  let total = head.size;

  for (const { name, size } of rest) {
    assert.ok(total + size <= cap, `${name} passes the slice cap`);
    total += size;
  }
}

export async function exactFitBytes(instance: Instance, postKey: string, cap: number) {
  const base = 1_000_000;
  const {
    slices: [single],
  } = await exportWithPostText(instance, postKey, base);

  assert.ok(single !== undefined, "the Export holds a slice");

  return base + cap - sizeSum(single.filter(({ name }) => !name.endsWith(`/${postKey}`)));
}
