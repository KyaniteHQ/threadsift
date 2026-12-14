import { z } from "zod";

import { REPLACED_TASK_IDS, TASK_ROLE } from "../../../core/contract/export-contract.ts";
import type { Chunk } from "../../../core/contract/export-contract.ts";
import { exportFilesPrefix } from "../../../core/contract/file-keys.ts";
import { readWithin } from "../../../core/kernel/capped.ts";
import type { FileStore } from "../../../core/kernel/file-store.ts";

const CHUNK_BYTES = 1024 * 1024;

export const SEEN_CHUNK_IDS = 4096;

export const PRIVATE_ROWS = 131_072;

export const OBJECT_ROWS = 1024;

const TEXT = new TextEncoder();

export type ChunkKind = "seen-items" | "seen-digests" | "task-runs" | "tasks";

export type ChunkRow = ReadonlyArray<number>;

const RowsSchema = z.array(z.array(z.number().int()).min(1).readonly()).readonly();

export interface ChunkNaming {
  readonly exportId: number;
  readonly part: number;
  readonly job: number;
  readonly attempt: number;
}

export interface ChunkObject {
  readonly key: string;
  readonly bytes: Uint8Array;
}

export interface ChunkStore {
  readonly rowsOf: (key: string) => Promise<ReadonlyArray<ChunkRow>>;
  readonly put: (kind: ChunkKind, rows: ReadonlyArray<ChunkRow>) => string;
  readonly supersede: (keys: ReadonlyArray<string>) => void;
  readonly objects: () => ReadonlyArray<ChunkObject>;
  readonly superseded: () => ReadonlyArray<string>;
  readonly reserve: (rows: number) => void;
  readonly spent: () => number;
}

async function storedRows(
  files: Readonly<Pick<FileStore, "get">>,
  key: string,
): Promise<ReadonlyArray<ChunkRow>> {
  const body = await files.get(key);
  const bytes = body === null ? null : await readWithin(body, CHUNK_BYTES);

  if (bytes === null) throw new Error(`The Export object ${key} is missing or too large`);

  return RowsSchema.parse(JSON.parse(new TextDecoder().decode(bytes)));
}

export function chunkStore(
  files: Readonly<Pick<FileStore, "get">>,
  { exportId, part, job, attempt }: Readonly<ChunkNaming>,
): ChunkStore {
  const written: Array<ChunkObject> = [];
  const superseded: Array<string> = [];
  const held = new Map<string, ReadonlyArray<ChunkRow>>();
  let rows = 0;
  let reserved = 0;
  const kept = (key: string, read: ReadonlyArray<ChunkRow>) => {
    rows += read.length + OBJECT_ROWS;
    held.set(key, read);

    return read;
  };

  return {
    rowsOf: async (key) => held.get(key) ?? kept(key, await storedRows(files, key)),
    put: (kind, put) => {
      const key = `${exportFilesPrefix(exportId)}${kind}-${String(written.length + 1)}-${String(part)}-${String(job)}-${String(attempt)}`;

      written.push({ key, bytes: TEXT.encode(JSON.stringify(kept(key, put))) });

      return key;
    },
    supersede: (keys) => {
      superseded.push(...keys);
    },
    objects: () => [...written],
    superseded: () => [...superseded],
    reserve: (change) => {
      reserved += change;
    },
    spent: () => rows + reserved,
  };
}

interface Held {
  readonly stored: Chunk | null;
  readonly rows: ReadonlyArray<ChunkRow> | null;
  readonly dirty: boolean;
}

function writeOf({ rows, dirty }: Readonly<Held>): number {
  return dirty && rows !== null ? rows.length + OBJECT_ROWS : 0;
}

function keyOf(row: ChunkRow): number {
  return row[0] ?? 0;
}

function lastOf(held: Readonly<Held>): number {
  return held.rows === null ? (held.stored?.last ?? 0) : keyOf(held.rows.at(-1) ?? []);
}

function at<Row>(rows: ReadonlyArray<Row>, key: (row: Row) => number, wanted: number): number {
  let low = 0;
  let high = rows.length;

  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const row = rows[middle];

    if (row !== undefined && key(row) < wanted) low = middle + 1;
    else high = middle;
  }

  return low;
}

export function foundRow(rows: ReadonlyArray<ChunkRow>, wanted: number): ChunkRow | null {
  const row = rows[at(rows, keyOf, wanted)];

  return row !== undefined && keyOf(row) === wanted ? row : null;
}

function sumOf(held: ReadonlyArray<Held>, cost: (one: Readonly<Held>) => number): number {
  return held.reduce((sum, one) => sum + cost(one), 0);
}

function split(rows: ReadonlyArray<ChunkRow>, cap: number): ReadonlyArray<ReadonlyArray<ChunkRow>> {
  const parts = Math.max(1, Math.ceil(rows.length / cap));
  const size = Math.ceil(rows.length / parts);

  return Array.from({ length: parts }, (_, part) => rows.slice(part * size, (part + 1) * size));
}

function boundsOf(rows: ReadonlyArray<ChunkRow>): Omit<Chunk, "key"> {
  return {
    first: keyOf(rows[0] ?? []),
    last: keyOf(rows.at(-1) ?? []),
    count: rows.length,
    kept: rows.filter((row) => row[2] === TASK_ROLE.kept).length,
  };
}

export interface ChunkList {
  readonly length: number;
  readonly keys: ReadonlyArray<string>;
  readonly rowsAt: (index: number) => Promise<ReadonlyArray<ChunkRow>>;
  readonly find: (wanted: number) => Promise<ChunkRow | null>;
  readonly append: (rows: ReadonlyArray<ChunkRow>) => Promise<void>;
  readonly insert: (rows: ReadonlyArray<ChunkRow>) => Promise<boolean>;
  readonly flush: () => ReadonlyArray<Chunk>;
  readonly bounds: () => ReadonlyArray<Omit<Chunk, "key">>;
}

export function chunkList(
  store: Readonly<ChunkStore>,
  kind: ChunkKind,
  chunks: ReadonlyArray<Chunk>,
): ChunkList {
  return new HeldChunks(store, kind, chunks);
}

class HeldChunks implements ChunkList {
  readonly #store: ChunkStore;
  readonly #kind: ChunkKind;
  readonly #cap: number;
  #held: ReadonlyArray<Held>;

  constructor(store: Readonly<ChunkStore>, kind: ChunkKind, chunks: ReadonlyArray<Chunk>) {
    this.#store = store;
    this.#kind = kind;
    this.#cap = kind === "tasks" ? REPLACED_TASK_IDS : SEEN_CHUNK_IDS;
    this.#held = chunks.map((stored) => ({ stored, rows: null, dirty: false }));
  }

  get length(): number {
    return this.#held.length;
  }

  get keys(): ReadonlyArray<string> {
    return this.#held.flatMap(({ stored }) => (stored === null ? [] : [stored.key]));
  }

  async rowsAt(index: number): Promise<ReadonlyArray<ChunkRow>> {
    const held = this.#held[index];

    if (held === undefined) return [];
    if (held.rows !== null) return held.rows;

    const rows = held.stored === null ? [] : await this.#store.rowsOf(held.stored.key);

    this.#held = this.#held.with(index, { ...held, rows });

    return rows;
  }

  async find(wanted: number): Promise<ChunkRow | null> {
    return foundRow(await this.rowsAt(at(this.#held, lastOf, wanted)), wanted);
  }

  async append(rows: ReadonlyArray<ChunkRow>): Promise<void> {
    if (rows.length === 0) return;

    const index = this.#held.length - 1;
    const tail = this.#held[index];
    const open = tail !== undefined && (tail.rows?.length ?? tail.stored?.count ?? 0) < this.#cap;
    const kept = open ? await this.rowsAt(index) : [];

    this.#replace(open ? index : this.#held.length, open ? 1 : 0, [...kept, ...rows]);
  }

  insert(rows: ReadonlyArray<ChunkRow>): Promise<boolean> {
    return rows.reduce<Promise<boolean>>(
      async (before, row) => (await before) && this.#inserted(row),
      Promise.resolve(true),
    );
  }

  async #inserted(row: ChunkRow): Promise<boolean> {
    const wanted = keyOf(row);
    const index = Math.min(at(this.#held, lastOf, wanted), Math.max(0, this.#held.length - 1));
    const rows = await this.rowsAt(index);
    const place = at(rows, keyOf, wanted);

    if (keyOf(rows[place] ?? []) === wanted && rows[place] !== undefined) return false;

    this.#replace(index, this.#held.length === 0 ? 0 : 1, rows.toSpliced(place, 0, row));

    return true;
  }

  #replace(index: number, count: number, rows: ReadonlyArray<ChunkRow>): void {
    const stored = this.#held[index]?.stored ?? null;
    const parts = split(rows, this.#cap).map((part, number) => ({
      stored: number === 0 && count > 0 ? stored : null,
      rows: part,
      dirty: true,
    }));
    const replaced = this.#held.slice(index, index + count);

    this.#store.reserve(sumOf(parts, writeOf) - sumOf(replaced, writeOf));
    this.#held = this.#held.toSpliced(index, count, ...parts);
  }

  bounds(): ReadonlyArray<Omit<Chunk, "key">> {
    return this.#held.flatMap(({ stored, rows }) => {
      if (rows === null) return stored === null ? [] : [stored];

      return [boundsOf(rows)];
    });
  }

  flush(): ReadonlyArray<Chunk> {
    this.#store.supersede(
      this.#held.flatMap(({ stored, dirty }) => (dirty && stored !== null ? [stored.key] : [])),
    );
    this.#held = this.#held.map((held) => {
      if (!held.dirty || held.rows === null) return held;

      const rows = held.rows;

      this.#store.reserve(-writeOf(held));
      const stored = { ...boundsOf(rows), key: this.#store.put(this.#kind, rows) };

      return { stored, rows, dirty: false };
    });

    return this.#held.flatMap(({ stored }) => (stored === null ? [] : [stored]));
  }
}
