import type { Chunk } from "../../../core/contract/export-contract.ts";
import { SEEN_CHUNK_IDS, foundRow } from "./export-chunks.ts";
import type { ChunkRow, ChunkStore } from "./export-chunks.ts";

export type TaskRuns = ReadonlyArray<ReadonlyArray<Chunk>>;

export interface TaskRunList {
  readonly runs: TaskRuns;
  readonly referencesIn: (run: number, task: number) => Promise<number>;
}

function counts(tasks: ReadonlyArray<number>): ReadonlyArray<ChunkRow> {
  const counted = new Map<number, number>();

  for (const task of tasks) counted.set(task, (counted.get(task) ?? 0) + 1);

  return [...counted].toSorted(([left], [right]) => left - right);
}

function writtenRun(
  store: Readonly<Pick<ChunkStore, "put">>,
  tasks: ReadonlyArray<number>,
): ReadonlyArray<Chunk> {
  const rows = counts(tasks.filter((task) => task > 0));

  return Array.from({ length: Math.ceil(rows.length / SEEN_CHUNK_IDS) }, (_, part) => {
    const chunk = rows.slice(part * SEEN_CHUNK_IDS, (part + 1) * SEEN_CHUNK_IDS);

    return {
      first: chunk[0]?.[0] ?? 0,
      last: chunk.at(-1)?.[0] ?? 0,
      count: chunk.length,
      kept: 0,
      key: store.put("task-runs", chunk),
    };
  });
}

export function taskRunList(
  store: Readonly<Pick<ChunkStore, "put" | "rowsOf">>,
  held: TaskRuns,
  tasks: ReadonlyArray<number>,
): TaskRunList {
  const written = writtenRun(store, tasks);
  const runs = written.length === 0 ? held : [...held, written];

  return {
    runs,
    referencesIn: async (run, task) => {
      const chunk = runs[run]?.find(({ first, last }) => first <= task && task <= last);

      return chunk === undefined ? 0 : (foundRow(await store.rowsOf(chunk.key), task)?.[1] ?? 0);
    },
  };
}
