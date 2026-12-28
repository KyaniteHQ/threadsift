import type { JobQueue } from "../src/core/kernel/job-queue.ts";
import { ANY_COLUMN, UNKNOWN_COLUMN, mayName, maybeNames } from "./write-graph.ts";
import type { Operation, Unit, Write, WriteGraph } from "./write-graph.ts";

export interface Touched<Table extends string = string, Column extends string = string> {
  readonly table: Table;
  readonly columns?: ReadonlyArray<Column> | undefined;
  readonly operations?: ReadonlyArray<Operation>;
}

export type UnitId = `src/${string}.ts#${string}`;

export type Exemptions = Readonly<Record<UnitId, string>>;

export interface Derivation {
  readonly from: ReadonlyArray<Touched>;
  readonly to: Touched;
  readonly naming?: string;
  readonly because: string;
  readonly unaffected: Exemptions;
  readonly completedBy?: Readonly<Record<UnitId, UnitId>> | undefined;
}

export interface QueueRule {
  readonly due: ReadonlyArray<Touched>;
  readonly told: ReadonlyArray<keyof JobQueue>;
  readonly unaffected: Exemptions;
}

function touches(write: Write, { table, columns, operations }: Touched): boolean {
  return (
    write.table === table &&
    (operations === undefined || operations.includes(write.operation)) &&
    (columns === undefined ||
      write.columns.some((column) => column === ANY_COLUMN || columns.includes(column)))
  );
}

function mayTouch(write: Write, source: Touched): boolean {
  return (
    touches(write, source) ||
    (touches(write, { ...source, columns: undefined }) &&
      source.columns?.some((column) => write.columns.some((each) => mayName(column, each))) ===
        true)
  );
}

function carries(write: Write, { table, columns }: Touched): boolean {
  return (
    write.table === table &&
    columns?.some((column) => write.columns.some((each) => maybeNames(column, each))) === true
  );
}

function named({ table, columns }: Touched): string {
  return columns === undefined ? table : columns.map((column) => `${table}.${column}`).join(", ");
}

function targetOf(to: Touched, naming: string | undefined): string {
  return naming === undefined ? named(to) : `${named(to)} for ${naming}`;
}

class Search {
  private readonly graph: WriteGraph;
  private readonly answers: (unit: Unit) => boolean;
  private readonly endsAt: (unit: Unit, id: string) => boolean;
  private readonly known = new Map<string, boolean>();

  constructor(
    graph: WriteGraph,
    answers: (unit: Unit) => boolean,
    endsAt: (unit: Unit, id: string) => boolean,
  ) {
    this.graph = graph;
    this.answers = answers;
    this.endsAt = endsAt;
  }

  reaches(id: string): boolean {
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

      if (unit !== undefined && (users.size === 0 || this.endsAt(unit, id))) {
        silent.add(id);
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
      .filter((write) => from.some((source) => mayTouch(write, source)))
      .flatMap((write) => [...search.silentCallers(id)].map((caller) => ({ write, caller }))),
  );
}

function columnsText(columns: Write["columns"]): string {
  if (columns.includes(ANY_COLUMN)) return "";

  return columns.includes(UNKNOWN_COLUMN)
    ? " (its columns cannot be read here, so it may write any)"
    : ` (${columns.join(", ")})`;
}

function judged(
  findings: ReadonlyArray<Finding>,
  unaffected: Exemptions,
  { rule, repair }: Readonly<{ rule: string; repair: string }>,
): ReadonlyArray<string> {
  const callers = new Set(findings.map(({ caller }) => caller));

  return [
    ...findings.flatMap(({ write: { path, line, operation, table, columns }, caller }) =>
      Object.hasOwn(unaffected, caller)
        ? []
        : [
            `${path}:${String(line)} ${caller} runs this ${operation} of ${table}${columnsText(columns)}, ${repair}`,
          ],
    ),
    ...Object.keys(unaffected)
      .filter((caller) => !callers.has(caller))
      .map(
        (caller) => `${rule} lists ${caller} as unaffected, and nothing there needs it; remove it`,
      ),
  ];
}

function usedFrom({ units }: WriteGraph, start: string): ReadonlySet<string> {
  const used = new Set([start]);

  for (const id of used) for (const each of units.get(id)?.uses ?? []) used.add(each);

  return used;
}

function uncompleted(
  graph: WriteGraph,
  completedBy: NonNullable<Derivation["completedBy"]>,
  target: string,
): ReadonlyArray<string> {
  return Object.entries(completedBy).flatMap(([exempt, finisher]) =>
    [...(graph.users.get(exempt) ?? [])].flatMap((user) =>
      usedFrom(graph, user).has(finisher)
        ? []
        : [
            `${user} calls ${exempt} and no longer reaches ${finisher}, which writes ${target} in its place`,
          ],
    ),
  );
}

export function staleDerived(
  graph: WriteGraph,
  { from, to, naming, because, unaffected, completedBy = {} }: Derivation,
): ReadonlyArray<string> {
  const target = targetOf(to, naming);
  const endsAt = ({ composes, runs }: Unit, id: string) =>
    (composes && (naming === undefined || runs)) || Object.hasOwn(unaffected, id);
  const writers = new Search(
    graph,
    ({ writes }) => writes.some((write) => touches(write, to)),
    endsAt,
  );
  const search =
    naming === undefined
      ? writers
      : new Search(
          graph,
          ({ calls }) =>
            calls.some(({ callee, names }) => names.has(naming) && writers.reaches(callee)),
          endsAt,
        );

  const findings = findingsOf(graph, search, from).filter(({ write }) => !carries(write, to));

  const unfinished = Object.values(completedBy).flatMap((finisher) =>
    search.reaches(finisher)
      ? []
      : [`${finisher} no longer writes ${target}, which callers leave to it`],
  );

  return [
    ...judged(findings, unaffected, {
      rule: `The derivation of ${target}`,
      repair: `and no statement beside it writes ${target}, which follows from it: ${because}. Add that write to the same batch, or list the function under unaffected in tools/derived-rows.ts with the reason why nothing goes stale`,
    }),
    ...uncompleted(graph, completedBy, target),
    ...unfinished,
  ];
}

export function untoldQueue(
  graph: WriteGraph,
  { due, told, unaffected }: QueueRule,
): ReadonlyArray<string> {
  const calls = told.map((method) => `jobs.${method}`);
  const search = new Search(
    graph,
    ({ methods }) => calls.some((call) => methods.has(call)),
    ({ runs }, id) => runs || Object.hasOwn(unaffected, id),
  );

  return judged(findingsOf(graph, search, due), unaffected, {
    rule: "The rule for due jobs",
    repair:
      "which makes a job due, and never tells the job queue, so the job waits for the next poll. Call ports.jobs.wake() after the batch or enqueue the job ids, or list the function under unaffected in tools/derived-rows.ts with the reason",
  });
}

const IDENTITY = /\.(?:id|key|\w+(?:Id|Key))$/u;

export interface Making {
  readonly madeBy: ReadonlyArray<UnitId>;
  readonly naming?: string;
  readonly from: ReadonlyArray<Touched>;
  readonly to: Touched;
  readonly alsoReads: Readonly<Record<string, string>>;
}

function listing({ table, columns }: Touched, read: string): boolean {
  return columns === undefined
    ? read.startsWith(`${table}.`)
    : columns.some((column) => read === `${table}.${column}`);
}

function readBy({ units, tables }: WriteGraph, makers: ReadonlyArray<string>): ReadonlySet<string> {
  const reached = new Set(makers);
  const read = new Set<string>();

  for (const id of reached) {
    const unit = units.get(id);

    for (const used of unit?.uses ?? []) reached.add(used);
    for (const column of unit?.mentions ?? []) {
      const [table = ""] = column.split(".");

      const links = tables.get(table)?.every((each) => IDENTITY.test(`${table}.${each}`)) === true;

      if (links || !IDENTITY.test(column)) read.add(links ? `${table}.${ANY_COLUMN}` : column);
    }
  }

  return read;
}

export function unlistedReads(
  graph: WriteGraph,
  { madeBy, from, to, naming, alsoReads }: Making,
): ReadonlyArray<string> {
  const target = targetOf(to, naming);

  const lost = madeBy.filter((maker) => !graph.units.has(maker));

  if (lost.length > 0) {
    return lost.map((maker) => `${maker} makes ${target} and does not exist any more`);
  }

  const read = readBy(graph, madeBy);
  const known = [{ table: to.table }, ...from];
  const listed = (column: string) => known.some((source) => listing(source, column));

  return [
    ...[...read].flatMap((column) =>
      listed(column) || Object.hasOwn(alsoReads, column)
        ? []
        : [
            `${target} is made from ${column} in ${madeBy.join(" or ")}, and the derivation does not follow that column. Add it to from in tools/derived-rows.ts, or to alsoReads with the reason why nothing goes stale`,
          ],
    ),
    ...Object.keys(alsoReads).flatMap((column) =>
      read.has(column) && !listed(column)
        ? []
        : [`alsoReads of ${target} lists ${column} for nothing; remove it`],
    ),
  ];
}

const CREDENTIAL = /^sealed/u;

const HELD_BACK = /^(?!lease|busy)\w*(?:until|nextAttemptAt|resetsAt|failures)$/iu;

export function undeclaredHolds(
  { tables }: WriteGraph,
  derivations: ReadonlyArray<Pick<Derivation, "from" | "to">>,
): ReadonlyArray<string> {
  return [...tables].flatMap(([table, columns]) =>
    columns.some((column) => CREDENTIAL.test(column))
      ? columns.flatMap((column) =>
          !HELD_BACK.test(column) ||
          derivations.some(
            ({ from, to }) =>
              to.table === table &&
              to.columns?.includes(column) === true &&
              from.some((source) => source.columns?.some((each) => CREDENTIAL.test(each)) === true),
          )
            ? []
            : [
                `${table}.${column} holds calls back for the credential in the same row, and no derivation in tools/derived-rows.ts says that a new credential ends it`,
              ],
        )
      : [],
  );
}

function unjudgedIn(
  table: string,
  all: ReadonlyArray<string>,
  singled: ReadonlyArray<string>,
  free: ReadonlySet<string>,
): ReadonlyArray<string> {
  const followed = new Set(singled.length === 0 ? all : singled);

  return [
    ...all.flatMap((column) =>
      followed.has(column) || free.has(column)
        ? []
        : [
            `Nothing in tools/derived-rows.ts says whether other rows follow from ${table}.${column}. Add it to the from of each derivation that repeats it, or to SOURCE_OF_NOTHING`,
          ],
    ),
    ...[...free].flatMap((column) =>
      followed.has(column)
        ? [`SOURCE_OF_NOTHING lists ${table}.${column}, and a derivation follows it; remove it`]
        : [],
    ),
  ];
}

export function unjudgedColumns(
  { tables }: WriteGraph,
  sources: ReadonlyArray<Touched>,
  sourceOfNothing: Readonly<Record<string, ReadonlyArray<string>>>,
): ReadonlyArray<string> {
  return [...Map.groupBy(sources, ({ table }) => table)].flatMap(([table, entries]) =>
    unjudgedIn(
      table,
      tables.get(table) ?? [],
      entries.flatMap(({ columns }) => columns ?? []),
      new Set(sourceOfNothing[table]),
    ),
  );
}

export function mislabelledTriggers(
  labelled: ReadonlySet<string>,
  written: ReadonlySet<string>,
): ReadonlyArray<string> {
  return [
    ...[...written].flatMap((table) =>
      labelled.has(table)
        ? []
        : [`A trigger writes ${table}, and tools/derived-rows.ts does not say KEPT_BY_TRIGGERS`],
    ),
    ...[...labelled].flatMap((table) =>
      written.has(table)
        ? []
        : [`tools/derived-rows.ts says that triggers keep ${table}, and no trigger writes it`],
    ),
  ];
}

const END_TIME = /deadline|expires|until/iu;

export function unreadEndTimes({ tables, tablePlaces, read }: WriteGraph): ReadonlyArray<string> {
  return [...tables].flatMap(([table, columns]) =>
    columns
      .filter((column) => END_TIME.test(column) && !read.has(`${table}.${column}`))
      .map(
        (column) =>
          `${tablePlaces.get(table) ?? ""} No query reads ${table}.${column}, so nothing ends when that time has passed. Add the sweep or the condition that ends the row, or remove the column`,
      ),
  );
}
