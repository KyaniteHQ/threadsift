import { z } from "zod";

import { REPLACED_PAGE_BYTES, TASK_ROLE } from "../../../core/contract/export-contract.ts";
import type { TaskRole } from "../../../core/contract/export-contract.ts";
import { REPLACED_PAGES_PER_UNIT } from "../../../core/contract/restore-check-contract.ts";
import {
  IndexPageSchema,
  TaskPageSchema,
  againIndexPath,
  againTasksPath,
} from "../../export/core/export-format.ts";
import type { Replaced } from "../../export/core/export-format.ts";
import { entryBytes } from "../../export/core/zip-read.ts";
import type { ZipEntry, ZipSource } from "../../export/core/zip-read.ts";
import { parsedJsonBytes } from "./restore-lines.ts";
import type { Row } from "./restore-lines.ts";
import { RestoreRefused } from "./restore-refusal.ts";
import type { Release } from "./restore-source.ts";

export class PagesSpent extends Error {}

export interface IndexEntry {
  readonly id: number;
  readonly attempt: number;
  readonly tOld: number;
  readonly tNew: number;
}

export interface TaskTriple {
  readonly itemId: number;
  readonly role: TaskRole;
  readonly page: number;
  readonly rank: number;
}

export interface ReplacedLookup {
  readonly replaced: Replaced;
  readonly entryOf: (id: number) => Promise<IndexEntry | null>;
  readonly taskRole: (taskId: number) => Promise<TaskTriple | null>;
}

interface Bounds {
  readonly first: number;
  readonly last: number;
}

function holding<Held>(
  rows: ReadonlyArray<Held>,
  [first, last]: readonly [(row: Held) => number, (row: Held) => number],
  id: number,
): number {
  let low = 0;
  let high = rows.length - 1;

  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const row = rows[middle];

    if (row === undefined) return -1;
    if (id < first(row)) high = middle - 1;
    else if (id > last(row)) low = middle + 1;
    else return middle;
  }

  return -1;
}

const BOUNDS = [(page: Bounds) => page.first, (page: Bounds) => page.last] as const;

function refusedPage(what: string): RestoreRefused {
  return new RestoreRefused(
    "format",
    `The ${what} of the replaced Items does not match the manifest`,
  );
}

function ascending(ids: ReadonlyArray<number>, { first, last }: Bounds): boolean {
  return (
    ids[0] === first &&
    ids.at(-1) === last &&
    ids.every((id, at) => at === 0 || id > (ids[at - 1] ?? id))
  );
}

function indexPage(bytes: Uint8Array, bounds: Readonly<Bounds & { count: number }>) {
  const rows = parsedJsonBytes(IndexPageSchema, bytes);
  const ids = rows?.map(([id]) => id) ?? [];

  if (rows === null || rows.length !== bounds.count || !ascending(ids, bounds)) {
    throw refusedPage("index");
  }

  return rows.map(([id, attempt, tOld, tNew]) => ({ id, attempt, tOld, tNew }));
}

function taskPage(bytes: Uint8Array, page: number, bounds: Replaced["tasks"][number]) {
  const rows = parsedJsonBytes(TaskPageSchema, bytes);
  const ids = rows?.map(([id]) => id) ?? [];
  const kept = rows?.filter(([, , role]) => role === TASK_ROLE.kept).length;

  if (
    rows === null ||
    rows.length !== bounds.count ||
    kept !== bounds.kept ||
    !ascending(ids, bounds)
  ) {
    throw refusedPage("task list");
  }

  let rank = 0;

  return rows.map(([taskId, itemId, role]) => {
    const triple = { taskId, itemId, role, page, rank };

    if (role === TASK_ROLE.kept) rank += 1;

    return triple;
  });
}

function found<Held>(
  rows: ReadonlyArray<Held>,
  key: (row: Held) => number,
  id: number,
): Held | null {
  return rows[holding(rows, [key, key], id)] ?? null;
}

type PageRead = (path: string) => Promise<Uint8Array>;

function pageReader(
  source: Readonly<ZipSource>,
  directory: Readonly<Release["directory"]>,
): PageRead {
  let loads = 0;
  let named: ReadonlyMap<string, ZipEntry> | undefined;

  return (path) => {
    if (loads >= REPLACED_PAGES_PER_UNIT) throw new PagesSpent();

    named ??= new Map(directory.entries.toReversed().map((entry) => [entry.name, entry]));
    const entry = named.get(`${directory.root}/${path}`);

    if (entry === undefined || entry.size > REPLACED_PAGE_BYTES) throw refusedPage("page size");

    loads += 1;

    return entryBytes(source, entry);
  };
}

function cached<Page>() {
  const pages = new Map<number, Promise<Page>>();

  return (at: number, load: () => Promise<Page>): Promise<Page> => {
    const page = pages.get(at) ?? load();

    pages.set(at, page);

    return page;
  };
}

export function replacedLookup(
  source: Readonly<ZipSource>,
  { directory, manifest }: Readonly<Release>,
): ReplacedLookup | null {
  if (manifest.format === 1) return null;

  const { replaced } = manifest;
  const read = pageReader(source, directory);
  const index = cached<ReadonlyArray<IndexEntry>>();
  const tasks = cached<ReadonlyArray<TaskTriple & { readonly taskId: number }>>();

  return {
    replaced,
    entryOf: async (id) => {
      const at = holding(replaced.index, BOUNDS, id);
      const bounds = replaced.index[at];

      if (bounds === undefined) return null;

      const rows = await index(at, async () =>
        indexPage(await read(againIndexPath(at + 1)), bounds),
      );

      return found(rows, (row) => row.id, id);
    },
    taskRole: async (taskId) => {
      const at = holding(replaced.tasks, BOUNDS, taskId);
      const bounds = replaced.tasks[at];

      if (bounds === undefined) return null;

      const rows = await tasks(at, async () =>
        taskPage(await read(againTasksPath(at + 1)), at, bounds),
      );

      return found(rows, (row) => row.taskId, taskId);
    },
  };
}

const RowId = z.object({ id: z.number().int() });

export function rowIdOf(row: Readonly<Row>): number {
  return RowId.parse(row).id;
}
