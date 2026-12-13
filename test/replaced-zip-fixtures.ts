import assert from "node:assert/strict";

import { z } from "zod";

import {
  ATTEMPT_TABLES,
  REPLACED_PAGE_IDS,
  REPLACED_TASK_IDS,
} from "../src/core/contract/export-contract.ts";
import { ManifestSchema, recordPath } from "../src/features/export/core/export-format.ts";
import type { Replaced } from "../src/features/export/core/export-format.ts";
import {
  TEXT,
  entryOf,
  linesOf,
  recordLines,
  rootOf,
  withEntry,
  withManifest,
  withRecordLines,
} from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

export const WINNING_TITLE = "The winning title";

export const WINNING_TEXT = "The winning long text.";

export const RowSchema = z.looseObject({});

export type Row = z.infer<typeof RowSchema>;

const WINNING_CHILDREN = ATTEMPT_TABLES.filter((table) => table !== "ai_tasks");

export const againPath = (folder: number, table: string): string =>
  `again/${folder === 0 ? "" : `${String(folder)}/`}records/${table}.1.jsonl`;

export const rowsOf = (entries: Entries, table: string): ReadonlyArray<Row> =>
  recordLines(entries, table).map((line) => RowSchema.parse(JSON.parse(line)));

export const jsonl = (rows: ReadonlyArray<unknown>) =>
  TEXT.encode(rows.map((row) => `${JSON.stringify(row)}\n`).join(""));

const chunks = <Held>(
  rows: ReadonlyArray<Held>,
  size: number,
): ReadonlyArray<ReadonlyArray<Held>> =>
  Array.from({ length: Math.ceil(rows.length / size) }, (_, at) =>
    rows.slice(at * size, (at + 1) * size),
  );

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

function ownedRows(entries: Entries) {
  const owned = new Map<string, Map<unknown, Array<Row>>>();

  for (const table of ["items", "ai_tasks", ...WINNING_CHILDREN]) {
    const byOwner = new Map<unknown, Array<Row>>();

    for (const row of rowsOf(entries, table)) {
      const owner = row[table === "items" ? "id" : "item_id"];

      byOwner.set(owner, [...(byOwner.get(owner) ?? []), row]);
    }

    owned.set(table, byOwner);
  }

  return (table: string, id: number) => owned.get(table)?.get(id) ?? [];
}

function winningSets(entries: Entries, replacements: ReadonlyArray<Replacement>) {
  const owned = ownedRows(entries);
  const records = new Map<string, Winning>();
  const put = (folder: number, table: string, row: Row) => {
    const winning = records.get(againPath(folder, table)) ?? { folder, table, rows: [] };

    winning.rows.push(row);
    records.set(againPath(folder, table), winning);
  };
  const index = replacements
    .toSorted((left, right) => left.id - right.id)
    .map(({ id, attempt, newTask, change = (_, row) => row }) => {
      const tOld = Number(owned("digests", id)[0]?.["task_id"] ?? 0);
      const tNew = newTask ?? tOld;
      const old = owned("ai_tasks", id).find((task) => task["id"] === tOld);

      owned("items", id).forEach((row) => {
        put(0, "items", change("items", row));
      });
      WINNING_CHILDREN.forEach((table) => {
        owned(table, id).forEach((row) => {
          put(attempt, table, change(table, table === "digests" ? { ...row, task_id: tNew } : row));
        });
      });
      if (tNew !== tOld) put(attempt, "ai_tasks", change("ai_tasks", { ...old, id: tNew }));

      return [id, attempt, tOld, tNew] as const;
    });
  const files = replacements.flatMap(({ attempt, files: texts = [] }) =>
    texts.map(([key, text]) => [`again/${String(attempt)}/${key}`, TEXT.encode(text)] as const),
  );

  return { index, records: [...records.values()], files };
}

function tripleOf([id, , tOld, tNew]: readonly [number, number, number, number]) {
  if (tOld === tNew) return [[tOld, id, 2]];

  return [
    [tOld, id, 0],
    [tNew, id, 1],
  ];
}

export function withReplaced(
  entries: Entries,
  replacements: ReadonlyArray<Replacement>,
  taskPage = REPLACED_TASK_IDS,
): Entries {
  const root = rootOf(entries);
  const { index, records, files } = winningSets(entries, replacements);
  const triples = index
    .flatMap((entry) => tripleOf(entry))
    .filter(([task = 0]) => task > 0)
    .toSorted(([left = 0], [right = 0]) => left - right);
  const indexPages = chunks(index, REPLACED_PAGE_IDS);
  const taskPages = chunks(triples, taskPage);
  const winningItems = records.find(({ folder }) => folder === 0)?.rows ?? [];
  const added = new Map([
    ...records.map(
      ({ folder, table, rows }) => [`${root}${againPath(folder, table)}`, jsonl(rows)] as const,
    ),
    ...files.map(([path, bytes]) => [`${root}${path}`, bytes] as const),
    ...indexPages.map(
      (page, at) =>
        [`${root}again/index.${String(at + 1)}.json`, TEXT.encode(JSON.stringify(page))] as const,
    ),
    ...taskPages.map(
      (page, at) =>
        [`${root}again/tasks.${String(at + 1)}.json`, TEXT.encode(JSON.stringify(page))] as const,
    ),
  ]);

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
      index: indexPages.map((page) => pageOf(page)),
      tasks: taskPages.map((page) =>
        Object.assign(pageOf(page), { kept: page.filter(([, , role]) => role === 2).length }),
      ),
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
    record.folder === folder && record.table === table
      ? { folder, table, files: record.files, rows: rows.length }
      : record;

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

type Ids = ReadonlyArray<number>;

const withAdded = (
  entries: Entries,
  table: string,
  ids: Ids,
  row: (id: number, at: number) => Row,
) =>
  withRecordLines(entries, table, (lines) => [
    ...lines,
    ...ids.map((id, at) => JSON.stringify(row(id, at))),
  ]);

const url = (id: number) => `https://example.com/${String(id)}`;

export function withItemCopies(entries: Entries, ids: Ids, fields: (id: number) => Row): Entries {
  const [item = {}] = rowsOf(entries, "items");
  return withAdded(entries, "items", ids, (id) =>
    Object.assign({}, item, fields(id), {
      id,
      normalized_url: url(id),
      original_url: url(id),
      title: null,
      topic_id: null,
      article_words: null,
    }),
  );
}

const KEPT = { title: "Kept", topic: "Kept", tags: [], summary: "Kept.", keyPoints: ["Kept."] };
const KEPT_DIGEST = JSON.stringify(KEPT);

export function withKeptItems(entries: Entries, ids: Ids): Entries {
  const [digest = {}] = rowsOf(entries, "digests");
  const [task = {}] = rowsOf(entries, "ai_tasks");
  const first = Math.max(0, ...rowsOf(entries, "ai_tasks").map(({ id }) => Number(id))) + 1;
  const items = withItemCopies(entries, ids, () => ({ post_text: "Kept.", post_text_key: null }));
  const digests = withAdded(items, "digests", ids, (id, at) =>
    Object.assign({}, digest, { item_id: id, task_id: first + at, digest: KEPT_DIGEST }),
  );

  return withAdded(digests, "ai_tasks", ids, (id, at) =>
    Object.assign({}, task, { id: first + at, item_id: id, inputs: "{}", result: KEPT_DIGEST }),
  );
}

export function withSplitRecords(entries: Entries, table: string, files: number): Entries {
  const root = rootOf(entries);
  const name = `${root}${recordPath(table, 1)}`;
  const lines = linesOf(entryOf(entries, name));
  const filled = chunks(lines, Math.ceil(lines.length / (files - 1)));
  const parts = [filled[0] ?? [], [], ...filled.slice(1)];
  const split = [...entries].flatMap(([held, bytes]) =>
    held === name
      ? parts.map(
          (part, at) =>
            [
              `${root}${recordPath(table, at + 1)}`,
              TEXT.encode(part.map((line) => `${line}\n`).join("")),
            ] as const,
        )
      : [[held, bytes] as const],
  );

  return withManifest(new Map(split), (manifest) => ({
    ...manifest,
    tables: {
      ...manifest.tables,
      [table]: {
        rows: manifest.tables[table]?.rows ?? 0,
        files: parts.map((_, at) => recordPath(table, at + 1)),
      },
    },
  }));
}
