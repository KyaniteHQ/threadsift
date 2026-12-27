import type { JobQueue } from "../src/core/kernel/job-queue.ts";
import { ANY_COLUMN } from "./write-graph.ts";
import type { Operation, Unit, Write, WriteGraph } from "./write-graph.ts";

export interface Touched<Table extends string = string, Column extends string = string> {
  readonly table: Table;
  readonly columns?: ReadonlyArray<Column>;
  readonly operations?: ReadonlyArray<Operation>;
}

type Reasons = Readonly<Record<string, string>>;

export interface Derivation {
  readonly from: ReadonlyArray<Touched>;
  readonly to: Touched;
  readonly because: string;
  readonly unaffected: Reasons;
}

export interface QueueRule {
  readonly due: ReadonlyArray<Touched>;
  readonly told: ReadonlyArray<keyof JobQueue>;
  readonly unaffected: Reasons;
}

function touches(write: Write, { table, columns, operations }: Touched): boolean {
  return (
    write.table === table &&
    (operations === undefined || operations.includes(write.operation)) &&
    (columns === undefined ||
      write.columns.some((column) => column === ANY_COLUMN || columns.includes(column)))
  );
}

function named({ table, columns }: Touched): string {
  return columns === undefined ? table : columns.map((column) => `${table}.${column}`).join(", ");
}

class Search {
  private readonly graph: WriteGraph;
  private readonly answers: (unit: Unit) => boolean;
  private readonly endsAt: (unit: Unit) => boolean;
  private readonly known = new Map<string, boolean>();

  constructor(
    graph: WriteGraph,
    answers: (unit: Unit) => boolean,
    endsAt: (unit: Unit) => boolean,
  ) {
    this.graph = graph;
    this.answers = answers;
    this.endsAt = endsAt;
  }

  private reaches(id: string): boolean {
    const known = this.known.get(id);

    if (known !== undefined) return known;

    const seen = new Set([id]);

    for (const each of seen) {
      const unit = this.graph.units.get(each);

      if (unit !== undefined && this.answers(unit)) {
        this.known.set(id, true);

        return true;
      }

      for (const used of unit?.uses ?? []) seen.add(used);
    }

    this.known.set(id, false);

    return false;
  }

  silentCallers(writer: string): ReadonlySet<string> {
    const silent = new Set<string>();
    const seen = new Set([writer]);

    for (const id of seen) {
      if (this.reaches(id)) continue;

      const unit = this.graph.units.get(id);
      const users = this.graph.users.get(id) ?? new Set();

      if (unit !== undefined && (users.size === 0 || this.endsAt(unit))) {
        silent.add(unit.name);
        continue;
      }

      for (const user of users) seen.add(user);
    }

    return silent;
  }
}

interface Finding {
  readonly write: Write;
  readonly caller: string;
}

function findingsOf(
  graph: WriteGraph,
  search: Search,
  from: ReadonlyArray<Touched>,
): ReadonlyArray<Finding> {
  return [...graph.units].flatMap(([id, { writes }]) =>
    writes
      .filter((write) => from.some((source) => touches(write, source)))
      .flatMap((write) => [...search.silentCallers(id)].map((caller) => ({ write, caller }))),
  );
}

function judged(
  findings: ReadonlyArray<Finding>,
  unaffected: Reasons,
  { rule, repair }: Readonly<{ rule: string; repair: string }>,
): ReadonlyArray<string> {
  const callers = new Set(findings.map(({ caller }) => caller));

  return [
    ...findings.flatMap(({ write: { path, line, operation, table, columns }, caller }) =>
      unaffected[caller] === undefined
        ? [
            `${path}:${String(line)} ${caller} runs this ${operation} of ${table}${columns.includes(ANY_COLUMN) ? "" : ` (${columns.join(", ")})`}, ${repair}`,
          ]
        : [],
    ),
    ...Object.keys(unaffected)
      .filter((caller) => !callers.has(caller))
      .map(
        (caller) => `${rule} lists ${caller} as unaffected, and nothing there needs it; remove it`,
      ),
  ];
}

export function staleDerived(
  graph: WriteGraph,
  { from, to, because, unaffected }: Derivation,
): ReadonlyArray<string> {
  const target = named(to);
  const search = new Search(
    graph,
    ({ writes }) => writes.some((write) => touches(write, to)),
    ({ composes }) => composes,
  );

  return judged(findingsOf(graph, search, from), unaffected, {
    rule: `The derivation of ${target}`,
    repair: `and no statement beside it writes ${target}, which follows from it: ${because}. Add that write to the same batch, or list the function under unaffected in tools/derived-rows.ts with the reason why nothing goes stale`,
  });
}

export function untoldQueue(
  graph: WriteGraph,
  { due, told, unaffected }: QueueRule,
): ReadonlyArray<string> {
  const calls = told.map((method) => `jobs.${method}`);
  const search = new Search(
    graph,
    ({ methods }) => calls.some((call) => methods.has(call)),
    ({ runs }) => runs,
  );

  return judged(findingsOf(graph, search, due), unaffected, {
    rule: "The rule for due jobs",
    repair:
      "which makes a job due, and never tells the job queue, so the job waits for the next poll. Call ports.jobs.wake() after the batch or enqueue the job ids, or list the function under unaffected in tools/derived-rows.ts with the reason",
  });
}

const END_TIME = /deadline|expires|until/iu;

export function unreadEndTimes({ tables, read }: WriteGraph): ReadonlyArray<string> {
  return [...tables].flatMap(([table, columns]) =>
    columns
      .filter((column) => END_TIME.test(column) && !read.has(`${table}.${column}`))
      .map(
        (column) =>
          `No query reads ${table}.${column}, so nothing ends when that time has passed. Add the sweep or the condition that ends the row, or remove the column`,
      ),
  );
}
