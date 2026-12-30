import type { SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { resultsOf } from "../kernel/batch-results.ts";
import type { ResultOf } from "../kernel/batch-results.ts";
import type { Database } from "../kernel/database.ts";
import { heldBatch } from "./restore-hold.ts";

type Statements = ReadonlyArray<BatchItem<"sqlite">>;

export interface Change<Result = unknown> {
  readonly before: Statements;
  readonly writes: Statements;
  readonly read: (resultOf: ResultOf) => Result;
}

type Changes = Readonly<Record<string, Change>>;

type ResultsOf<Named extends Changes> = {
  readonly [Name in keyof Named]: ReturnType<Named[Name]["read"]>;
};

const NO_RESULT = () => null;

export function beforeWrites(before: Statements): Change<null> {
  return { before, writes: [], read: NO_RESULT };
}

export function written(writes: Statements): Change<null> {
  return { before: [], writes, read: NO_RESULT };
}

export function readAlone<Read extends BatchItem<"sqlite">>(
  read: Read,
): Change<Read["_"]["result"]> {
  return { before: [], writes: [read], read: (resultOf) => resultOf(read) };
}

function readEach<Named extends Changes>(changes: Named, resultOf: ResultOf): ResultsOf<Named>;
function readEach(changes: Changes, resultOf: ResultOf): object {
  return Object.fromEntries(
    Object.entries(changes).map(([name, { read }]) => [name, read(resultOf)]),
  );
}

export function statementsOf({ before, writes }: Change): Statements {
  return [...before, ...writes];
}

export function together<Named extends Changes>(changes: Named): Change<ResultsOf<Named>> {
  const each = Object.values(changes);

  return {
    before: each.flatMap(({ before }) => before),
    writes: each.flatMap(({ writes }) => writes),
    read: (resultOf) => readEach(changes, resultOf),
  };
}

export function eachOf<Result>(
  changes: ReadonlyArray<Change<Result>>,
): Change<ReadonlyArray<Result>> {
  return {
    before: changes.flatMap(({ before }) => before),
    writes: changes.flatMap(({ writes }) => writes),
    read: (resultOf) => changes.map(({ read }) => read(resultOf)),
  };
}

export function sequence<Steps extends Changes>(steps: Steps): Change<ResultsOf<Steps>> {
  const [first, ...rest] = Object.values(steps);

  return {
    before: first?.before ?? [],
    writes: [...(first?.writes ?? []), ...rest.flatMap((step) => statementsOf(step))],
    read: (resultOf) => readEach(steps, resultOf),
  };
}

export async function commit<Named extends Changes>(
  db: Database,
  changes: Named,
  condition?: Readonly<SQLWrapper>,
): Promise<ResultsOf<Named> | null> {
  const all = together(changes);
  const statements = statementsOf(all);
  const results = await heldBatch(db, statements, condition);

  return results === null ? null : all.read(resultsOf(statements, results));
}
