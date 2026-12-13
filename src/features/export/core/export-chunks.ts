import { z } from "zod";

import { REPLACED_TASK_IDS, TASK_ROLE } from "../../../core/contract/export-contract.ts";
import type { Chunk } from "../../../core/contract/export-contract.ts";
import { exportFilesPrefix } from "../../../core/contract/file-keys.ts";
import { readWithin } from "../../../core/kernel/capped.ts";
import type { FileStore } from "../../../core/kernel/file-store.ts";

const CHUNK_BYTES = 1024 * 1024;

const SEEN_CHUNK_IDS = 4096;

const TEXT = new TextEncoder();

export type ChunkKind = "seen-open" | "seen-digests" | "seen-tasks" | "tasks";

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
}

export function chunkStore(
  files: Readonly<Pick<FileStore, "get">>,
  { exportId, part, job, attempt }: Readonly<ChunkNaming>,
): ChunkStore {
  const written: Array<ChunkObject> = [];
  const superseded: Array<string> = [];

  return {
    rowsOf: async (key) => {
      const body = await files.get(key);
      const bytes = body === null ? null : await readWithin(body, CHUNK_BYTES);

      if (bytes === null) throw new Error(`The Export object ${key} is missing or too large`);

      return RowsSchema.parse(JSON.parse(new TextDecoder().decode(bytes)));
    },
    put: (kind, rows) => {
      const key = `${exportFilesPrefix(exportId)}${kind}-${String(written.length + 1)}-${String(part)}-${String(job)}-${String(attempt)}`;

      written.push({ key, bytes: TEXT.encode(JSON.stringify(rows)) });

      return key;
    },
    supersede: (keys) => {
      superseded.push(...keys);
    },
    objects: () => [...written],
    superseded: () => [...superseded],
  };
}

interface Held {
  readonly stored: Chunk | null;
  readonly rows: ReadonlyArray<ChunkRow> | null;
  readonly dirty: boolean;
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
  readonly counted: (keys: ReadonlyArray<number>) => Promise<void>;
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
    const index = at(this.#held, lastOf, wanted);
    const rows = await this.rowsAt(index);
    const row = rows[at(rows, keyOf, wanted)];

    return row !== undefined && keyOf(row) === wanted ? row : null;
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

  counted(keys: ReadonlyArray<number>): Promise<void> {
    return keys.reduce<Promise<void>>(async (before, key) => {
      await before;
      await this.#placed(key, (found) => [key, (found?.[1] ?? 0) + 1]);
    }, Promise.resolve());
  }

  #inserted(row: ChunkRow): Promise<boolean> {
    return this.#placed(keyOf(row), (found) => (found === null ? row : null));
  }

  async #placed(
    wanted: number,
    next: (found: ChunkRow | null) => ChunkRow | null,
  ): Promise<boolean> {
    const index = Math.min(at(this.#held, lastOf, wanted), Math.max(0, this.#held.length - 1));
    const rows = await this.rowsAt(index);
    const place = at(rows, keyOf, wanted);
    const held = rows[place];
    const found = held !== undefined && keyOf(held) === wanted ? held : null;
    const row = next(found);

    if (row === null) return false;

    const placed = found === null ? rows.toSpliced(place, 0, row) : rows.with(place, row);

    this.#replace(index, this.#held.length === 0 ? 0 : 1, placed);

    return true;
  }

  #replace(index: number, count: number, rows: ReadonlyArray<ChunkRow>): void {
    const stored = this.#held[index]?.stored ?? null;
    const parts = split(rows, this.#cap).map((part, number) => ({
      stored: number === 0 && count > 0 ? stored : null,
      rows: part,
      dirty: true,
    }));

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
      const stored = { ...boundsOf(rows), key: this.#store.put(this.#kind, rows) };

      return { stored, rows, dirty: false };
    });

    return this.#held.flatMap(({ stored }) => (stored === null ? [] : [stored]));
  }
}
