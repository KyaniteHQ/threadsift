import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { z } from "zod";

import { ATTEMPT_TABLES } from "../src/core/contract/export-contract.ts";
import { ManifestSchema } from "../src/features/export/core/export-format.ts";
import type { Replaced } from "../src/features/export/core/export-format.ts";
import {
  downloadedZip,
  firstLongText,
  readyExport,
  savedLibrary,
} from "./export-restore-fixtures.ts";
import { Instance } from "./instance.ts";
import {
  TEXT,
  entriesOf,
  entryOf,
  linesOf,
  recordLines,
  rootOf,
  withEntry,
  withManifest,
  withRecordLines,
} from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

export const MIB = 1024 * 1024;

interface StagedImage {
  readonly key: string;
  readonly bytes: Uint8Array;
}

export interface StagedImages {
  readonly itemId: number;
  readonly images: ReadonlyArray<StagedImage>;
}

export function imagesOf(itemId: number, job: number, count: number, size: number): StagedImages {
  return {
    itemId,
    images: Array.from({ length: count }, (_, at) => ({
      key: `items/${String(itemId)}/img-${String(job)}-0-${String(at + 1)}.png`,
      bytes: new Uint8Array(size).fill(job + at),
    })),
  };
}

export async function storeImages(
  instance: Instance,
  { itemId, images }: Readonly<StagedImages>,
): Promise<void> {
  await Promise.all(images.map(({ key, bytes }) => instance.core.files.put(key, bytes)));
  instance.database.exec("delete from media where item_id = ?", itemId);

  for (const [at, { key, bytes }] of images.entries()) {
    instance.database.exec(
      "insert into media (item_id, kind, source_url, position, outcome, file_key, content_type, size) values (?, 'image', ?, ?, 'stored', ?, 'image/png', ?)",
      itemId,
      `https://example.com/${key}`,
      at,
      key,
      bytes.length,
    );
  }
}

export async function exportChangedOnRead(
  t: TestContext,
  instance: Instance,
  staged: Readonly<StagedImages>,
  change: () => Promise<void> | void,
): Promise<Entries> {
  const [first] = staged.images;

  assert.ok(first !== undefined, "the Item stores an image");
  await storeImages(instance, staged);

  const files = instance.core.files;
  const get = files.get.bind(files);
  let changed = false;

  t.mock.method(files, "get", async (name: string) => {
    const body = await get(name);

    if (name === first.key && !changed) {
      changed = true;
      await change();
    }

    return body;
  });

  const { id } = await readyExport(instance);

  t.mock.restoreAll();
  assert.ok(changed, `a slice read ${first.key}`);

  return entriesOf(await downloadedZip(instance, id));
}

export function notesOf(entries: Entries, itemId: number): ReadonlyArray<string> {
  const note = new RegExp(`/items/${String(itemId)}/note-[^/]+\\.md$`, "u");

  return [...entries.keys()].filter((name) => note.test(name));
}

export async function instanceWithLongText(): Promise<{ instance: Instance; itemId: number }> {
  const instance = await Instance.start();

  await instance.setUp();

  const { id } = firstLongText(await savedLibrary(instance, { inlineText: 1, fileText: 1 }));

  return { instance, itemId: id };
}

export const WINNING_TITLE = "The winning title";

export const WINNING_TEXT = "The winning long text.";

export const RowSchema = z.looseObject({});

type Row = z.infer<typeof RowSchema>;

const WINNING_CHILDREN = ATTEMPT_TABLES.filter((table) => table !== "ai_tasks");

export const againPath = (folder: number, table: string): string =>
  `again/${folder === 0 ? "" : `${String(folder)}/`}records/${table}.1.jsonl`;

const rowsOf = (entries: Entries, table: string): ReadonlyArray<Row> =>
  recordLines(entries, table).map((line) => RowSchema.parse(JSON.parse(line)));

const jsonl = (rows: ReadonlyArray<Row>) =>
  TEXT.encode(rows.map((row) => `${JSON.stringify(row)}\n`).join(""));

export const taskOf = (entries: Entries, itemId: number): number =>
  Number(rowsOf(entries, "digests").find((row) => row["item_id"] === itemId)?.["task_id"] ?? 0);

export const retitled = (table: string, row: Row): Row =>
  table === "items" || table === "digests" ? { ...row, title: WINNING_TITLE } : row;

const pageOf = (rows: ReadonlyArray<ReadonlyArray<number>>) => ({
  first: rows[0]?.[0] ?? 0,
  last: rows.at(-1)?.[0] ?? 0,
  count: rows.length,
});

export interface Replacement {
  readonly id: number;
  readonly attempt: number;
  readonly newTask?: number;
  readonly change?: (table: string, row: Row) => Row;
  readonly files?: ReadonlyArray<readonly [key: string, text: string]>;
}

interface Winning {
  readonly folder: number;
  readonly table: string;
  readonly rows: Array<Row>;
}

function winningSets(entries: Entries, replacements: ReadonlyArray<Replacement>) {
  const held = new Map(
    ["items", "ai_tasks", ...WINNING_CHILDREN].map((table) => [table, rowsOf(entries, table)]),
  );
  const records = new Map<string, Winning>();
  const files = new Map<string, Uint8Array>();
  const put = (folder: number, table: string, row: Row) => {
    const winning = records.get(againPath(folder, table)) ?? { folder, table, rows: [] };

    winning.rows.push(row);
    records.set(againPath(folder, table), winning);
  };
  const index = replacements
    .toSorted((left, right) => left.id - right.id)
    .map(({ id, attempt, newTask, change = (_, row) => row }) => {
      const owned = (table: string) =>
        (held.get(table) ?? []).filter((row) => row[table === "items" ? "id" : "item_id"] === id);
      const tOld = Number(owned("digests")[0]?.["task_id"] ?? 0);
      const tNew = newTask ?? tOld;
      const old = owned("ai_tasks").find((task) => task["id"] === tOld);

      owned("items").forEach((row) => {
        put(0, "items", change("items", row));
      });
      WINNING_CHILDREN.forEach((table) => {
        owned(table).forEach((row) => {
          put(attempt, table, change(table, table === "digests" ? { ...row, task_id: tNew } : row));
        });
      });
      if (tNew !== tOld) put(attempt, "ai_tasks", change("ai_tasks", { ...old, id: tNew }));

      return [id, attempt, tOld, tNew] as const;
    });

  replacements.forEach(({ attempt, files: texts = [] }) => {
    texts.forEach(([key, text]) => {
      files.set(`again/${String(attempt)}/${key}`, TEXT.encode(text));
    });
  });

  return { index, records: [...records.values()], files };
}

export function withReplaced(entries: Entries, replacements: ReadonlyArray<Replacement>): Entries {
  const root = rootOf(entries);
  const { index, records, files } = winningSets(entries, replacements);
  const triples = index
    .flatMap(([id, , tOld, tNew]) =>
      tOld === tNew
        ? [[tOld, id, 2]]
        : [
            [tOld, id, 0],
            [tNew, id, 1],
          ],
    )
    .filter(([task = 0]) => task > 0)
    .toSorted(([left = 0], [right = 0]) => left - right);
  const added = new Map([
    ...records.map(
      ({ folder, table, rows }) => [`${root}${againPath(folder, table)}`, jsonl(rows)] as const,
    ),
    ...[...files].map(([path, bytes]) => [`${root}${path}`, bytes] as const),
    [`${root}again/index.1.json`, TEXT.encode(JSON.stringify(index))],
    ...(triples.length === 0
      ? []
      : [[`${root}again/tasks.1.json`, TEXT.encode(JSON.stringify(triples))] as const]),
  ]);
  const winningItems = records.find(({ folder }) => folder === 0)?.rows ?? [];

  return withManifest(new Map([...entries, ...added]), (manifest) => ({
    ...manifest,
    format: 2,
    replaced: {
      items: index.length,
      openItems: winningItems.filter((row) => (row["open_work"] ?? null) !== null).length,
      digests: index.filter(([, , , tNew]) => tNew > 0).length,
      records: records.map(({ folder, table, rows }) => ({
        folder,
        table,
        files: 1,
        rows: rows.length,
      })),
      index: [pageOf(index)],
      tasks:
        triples.length === 0
          ? []
          : [{ ...pageOf(triples), kept: triples.filter(([, , role]) => role === 2).length }],
    },
  }));
}

export function withAgainLines(
  entries: Entries,
  [folder, table]: readonly [number, string],
  change: (rows: ReadonlyArray<Row>) => ReadonlyArray<Row>,
): Entries {
  const name = `${rootOf(entries)}${againPath(folder, table)}`;
  const rows = change(
    linesOf(entryOf(entries, name)).map((line) => RowSchema.parse(JSON.parse(line))),
  );
  const counted = (record: Readonly<Replaced["records"][number]>) =>
    record.folder === folder && record.table === table ? { ...record, rows: rows.length } : record;

  return withManifest(withEntry(entries, name, jsonl(rows)), (manifest) => {
    const read = ManifestSchema.parse(manifest);

    assert.ok(read.format === 2, "the zip is of format 2");

    return {
      ...manifest,
      replaced: { ...read.replaced, records: read.replaced.records.map(counted) },
    };
  });
}

export const withLine = (entries: Entries, table: string, id: number, change: (row: Row) => Row) =>
  withRecordLines(entries, table, (lines) =>
    lines.map((line) => {
      const row = RowSchema.parse(JSON.parse(line));

      return row[table === "digests" ? "item_id" : "id"] === id
        ? JSON.stringify(change(row))
        : line;
    }),
  );
