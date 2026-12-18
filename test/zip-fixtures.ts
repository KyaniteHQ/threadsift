import assert from "node:assert/strict";

import { z } from "zod";

import { joinedBytes, utf8Length } from "../src/core/contract/encoding.ts";
import { restoreDirectoryLimits } from "../src/core/contract/restore-contract.ts";
import { readDirectory } from "../src/features/export/core/zip-directory.ts";
import { entryBytes } from "../src/features/export/core/zip-read.ts";
import type { ZipDirectory, ZipEntry, ZipSource } from "../src/features/export/core/zip-read.ts";
import {
  CENTRAL_RECORD_BYTES,
  LOCAL_HEADER_BYTES,
  dosTimeOf,
  endOfArchive,
  packFiles,
} from "../src/features/export/core/zip.ts";
import type { ZipFile } from "../src/features/export/core/zip.ts";
import type { Instance } from "./instance.ts";

export const TEXT = new TextEncoder();

const ManifestSchema = z.looseObject({
  format: z.number(),
  migration: z.string().nullable(),
  tables: z.record(z.string(), z.looseObject({ files: z.array(z.string()), rows: z.number() })),
  sequences: z.record(z.string(), z.number()),
  openItems: z.number(),
  replaced: z
    .looseObject({
      items: z.number(),
      index: z
        .array(z.object({ first: z.number(), last: z.number(), count: z.number() }).readonly())
        .readonly(),
    })
    .optional(),
});

type Manifest = z.infer<typeof ManifestSchema>;

export type Entries = ReadonlyMap<string, Uint8Array>;

export function sourceOf(bytes: Uint8Array): ZipSource {
  return {
    size: bytes.length,
    read: async function* read(offset, length) {
      yield await Promise.resolve(bytes.subarray(offset, offset + length));
    },
  };
}

export function directoryOf(bytes: Uint8Array) {
  return readDirectory(sourceOf(bytes), restoreDirectoryLimits("container"));
}

export const dataStartOf = (entry: Readonly<ZipEntry>): number =>
  entry.headerOffset + LOCAL_HEADER_BYTES + utf8Length(entry.name);

const CENTRAL_NAME_LENGTH_AT = 28;

export function centralRecordOf(
  zip: Uint8Array,
  directory: Readonly<ZipDirectory>,
  entry: Readonly<ZipEntry>,
) {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);

  return directory.entries
    .slice(0, directory.entries.indexOf(entry))
    .reduce(
      (at) =>
        at +
        CENTRAL_RECORD_BYTES +
        view.getUint16(at + CENTRAL_NAME_LENGTH_AT, true) +
        view.getUint16(at + CENTRAL_NAME_LENGTH_AT + 2, true) +
        view.getUint16(at + CENTRAL_NAME_LENGTH_AT + 4, true),
      directory.offset,
    );
}

export function entryMatching(directory: Readonly<ZipDirectory>, part: string): ZipEntry {
  const found = directory.entries.find(({ name }) => name.includes(part));

  assert.ok(found !== undefined, `the zip holds an entry with ${part} in its name`);

  return found;
}

export async function entriesOf(bytes: Uint8Array): Promise<Entries> {
  const source = sourceOf(bytes);
  const directory = await directoryOf(bytes);

  const read = await Promise.all(
    directory.entries.map(async (entry) => [entry.name, await entryBytes(source, entry)] as const),
  );

  return new Map(read);
}

export const ZIP_DOS = dosTimeOf(Date.UTC(2026, 10, 24));

export function zipOfFiles(files: ReadonlyArray<ZipFile>): Uint8Array {
  const packed = packFiles(files, { offset: 0, dos: ZIP_DOS });

  return joinedBytes([
    packed.data,
    packed.directory,
    endOfArchive({
      entries: files.length,
      directoryOffset: packed.data.length,
      directorySize: packed.directory.length,
    }),
  ]);
}

export function zipOf(entries: Entries): Uint8Array {
  return zipOfFiles([...entries].map(([name, bytes]) => ({ name, bytes })));
}

export function itemNotesOf(entries: Entries): ReadonlyArray<readonly [string, string]> {
  const root = rootOf(entries);

  return [...entries].flatMap(([name, bytes]) =>
    name.startsWith(`${root}items/`) && name.endsWith(".md")
      ? [[name.slice(root.length), new TextDecoder().decode(bytes)] as const]
      : [],
  );
}

export function nameEndingWith(entries: Entries, ending: string): string {
  const found = [...entries.keys()].find((name) => name.endsWith(ending));

  assert.ok(found !== undefined, `the zip holds an entry ending ${ending}`);

  return found;
}

export function rootOf(entries: Entries): string {
  return nameEndingWith(entries, "/threadsift.json").slice(0, -"threadsift.json".length);
}

export function manifestOf(entries: Entries): Manifest {
  const bytes = entryOf(entries, nameEndingWith(entries, "/threadsift.json"));

  return ManifestSchema.parse(JSON.parse(new TextDecoder().decode(bytes)));
}

export function withEntry(entries: Entries, name: string, bytes: Uint8Array): Entries {
  return new Map([...entries, [name, bytes]]);
}

export function withoutEntry(entries: Entries, name: string): Entries {
  return new Map([...entries].filter(([each]) => each !== name));
}

export function withManifest(entries: Entries, change: (manifest: Manifest) => Manifest): Entries {
  const name = nameEndingWith(entries, "/threadsift.json");
  const changed = change(manifestOf(entries));

  return withEntry(entries, name, TEXT.encode(`${JSON.stringify(changed, null, 2)}\n`));
}

export function entryOf(entries: Entries, name: string): Uint8Array {
  const bytes = entries.get(name);

  assert.ok(bytes !== undefined, `the zip holds ${name}`);

  return bytes;
}

export function linesOf(bytes: Uint8Array): ReadonlyArray<string> {
  return new TextDecoder()
    .decode(bytes)
    .split("\n")
    .filter((line) => line !== "");
}

export function recordLines(entries: Entries, table: string): ReadonlyArray<string> {
  const root = rootOf(entries);

  return (manifestOf(entries).tables[table]?.files ?? []).flatMap((file) =>
    linesOf(entryOf(entries, `${root}${file}`)),
  );
}

const encoded = (lines: ReadonlyArray<string>) =>
  TEXT.encode(lines.map((line) => `${line}\n`).join(""));

export function withRecordLines(
  entries: Entries,
  table: string,
  change: (lines: ReadonlyArray<string>) => ReadonlyArray<string>,
): Entries {
  const name = nameEndingWith(entries, `/records/${table}.1.jsonl`);
  const old = linesOf(entryOf(entries, name));
  const lines = change(old);
  const next = withEntry(entries, name, encoded(lines));

  return withManifest(next, (manifest) => ({
    ...manifest,
    tables: {
      ...manifest.tables,
      [table]: {
        ...manifest.tables[table],
        files: manifest.tables[table]?.files ?? [],
        rows: (manifest.tables[table]?.rows ?? 0) + lines.length - old.length,
      },
    },
  }));
}

export function withMovedLine(entries: Entries, table: string, id: number): Entries {
  const name = nameEndingWith(entries, `/records/${table}.1.jsonl`);
  const lines = linesOf(entryOf(entries, name));
  const moved = lines.filter((line) => z.looseObject({}).parse(JSON.parse(line))["id"] === id);
  assert.equal(moved.length, 1, `the records of ${table} hold the line ${String(id)}`);

  return new Map(
    [...entries].flatMap(([held, bytes]) =>
      held === name
        ? [
            [name, encoded(lines.filter((line) => !moved.includes(line)))] as const,
            [`${name.slice(0, -"1.jsonl".length)}2.jsonl/`, encoded(moved)] as const,
          ]
        : [[held, bytes] as const],
    ),
  );
}

export function withCopiedLines(entries: Entries, table: string, from: string, to: string) {
  return withRecordLines(entries, table, (lines) => [
    ...lines,
    ...lines.map((line) => {
      assert.ok(line.includes(from), line);

      return line.replace(from, to);
    }),
  ]);
}

export function aheadZip(own: Instance, exported: Entries, id: number, articleId: number) {
  const aheadOf = (itemId: number) =>
    own.database.count("select generation + 1 as n from items where id = ?", itemId);
  const ahead = aheadOf(id);
  const articleAhead = aheadOf(articleId);
  const raised = (lines: ReadonlyArray<string>) =>
    lines.map((line) => {
      const row = z.looseObject({ item_id: z.number() }).parse(JSON.parse(line));
      return [id, articleId].includes(row.item_id)
        ? JSON.stringify({ ...row, generation: aheadOf(row.item_id) })
        : line;
    });
  const zipped = ["threads", "thread_comments", "digests"].reduce<Entries>(
    (changed, table) => withRecordLines(changed, table, raised),
    exported,
  );

  return { ahead, articleAhead, zipped };
}

export function assertSameBytes(actual: Uint8Array, expected: Uint8Array, what: string): void {
  if (Buffer.compare(actual, expected) === 0) return;

  const differing = actual.findIndex((byte, at) => byte !== expected[at]);
  const offset = differing === -1 ? Math.min(actual.length, expected.length) : differing;

  assert.fail(
    `${what}: ${String(actual.length)} bytes, expected ${String(expected.length)}, first difference at byte ${String(offset)}`,
  );
}

const IndexPageSchema = z.array(z.tuple([z.number(), z.number(), z.number(), z.number()]));

const TaskPageSchema = z.array(z.tuple([z.number(), z.number(), z.number()]));

function pagesOf<Row>(entries: Entries, name: string, schema: z.ZodType<ReadonlyArray<Row>>) {
  const page = new RegExp(`^[^/]+/again/${name}\\.\\d+\\.json$`, "u");

  return [...entries]
    .filter(([entry]) => page.test(entry))
    .flatMap(([, bytes]) => schema.parse(JSON.parse(new TextDecoder().decode(bytes))));
}

export const replacedPages = (entries: Entries) => ({
  index: pagesOf(entries, "index", IndexPageSchema),
  tasks: pagesOf(entries, "tasks", TaskPageSchema),
});

export function againLines(entries: Entries, table: string): ReadonlyArray<string> {
  const name = `${rootOf(entries)}again/1/records/${table}.1.jsonl`;

  return entries.has(name) ? linesOf(entryOf(entries, name)) : [];
}

export function withIndexNaming(entries: Entries, from: number, to: number): Entries {
  const name = `${rootOf(entries)}again/index.1.json`;
  const index = IndexPageSchema.parse(JSON.parse(new TextDecoder().decode(entryOf(entries, name))));
  const renamed = index.map((entry) => entry.with(0, entry[0] === from ? to : entry[0]));

  return withEntry(entries, name, TEXT.encode(JSON.stringify(renamed)));
}
