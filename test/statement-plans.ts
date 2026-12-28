import type { DatabaseSync } from "node:sqlite";

import { z } from "zod";

const StepSchema = z.object({ id: z.number(), parent: z.number(), detail: z.string() });

type Step = z.infer<typeof StepSchema>;

const TableSchema = z.object({ name: z.string(), sql: z.string() });

const PER_ROW = /^CORRELATED/u;
const RUNS_ONCE = /^(?:SCALAR|LIST) SUBQUERY|^MATERIALIZE/u;
const BRANCH = /^(?:LEFT|RIGHT|INDEX|MERGE|MULTI)/u;
const LISTED = /^LIST SUBQUERY/u;
const ARGUMENT = /^SCALAR SUBQUERY/u;
const SCANNED = /^SCAN (?<name>\S+)/u;
const JOINED_EXISTS = /^SCAN \S+ EXISTS/u;
const READ = /^(?:SCAN|SEARCH) (?<name>\S+)/u;
const FUNCTION_TABLE = /VIRTUAL TABLE/u;
const LOOKED_UP_IN = "CREATE BLOOM FILTER";
const ONE_ROW = /"id" = 1\)/u;
const SORTED = "USE TEMP B-TREE FOR ORDER BY";
const LIST_OPENED = /\bjson_(?:each|tree)\s*\(/giu;

const WRITTEN_OUT = /^\s*'/u;

const LIMITED = /\blimit\b/iu;
const RANGED_SEARCH = /^SEARCH (?<name>\S+)(?!.*=\?).*[<>]\?/u;
const UNKNOWN_HERE = /no such (?:table|column|index)/u;

const LIST_REBUILT =
  "the argument of this json_each is a subquery, which builds the whole list again for every row. Build the list once in a materialized CTE, or read the stored rows";
const LIST_PER_ROW =
  "this list is parsed again for every row, although it does not come from that row. Join json_each once, or build the list in a materialized CTE";

const LIST_DRIVES =
  "SQLite goes through this whole IN list for every row instead of looking the row up in it. Write +column in (...), so that the other condition leads and the list is only looked into";
const TABLE_SCANNED =
  "this subquery reads the whole table for every row outside it. Give its condition an index, or turn it into column in (select ...), which reads the table once";

const ALL_SORTED =
  "this page reads and sorts every row of the table to answer a few of them. Give the order an index";
function growingTables(database: DatabaseSync): ReadonlySet<string> {
  const tables = z
    .array(TableSchema)
    .parse(database.prepare("select name, sql from sqlite_master where type = 'table'").all());

  return new Set(tables.flatMap(({ name, sql }) => (ONE_ROW.test(sql) ? [] : [name])));
}

function tableOf(name: string, statement: string, tables: ReadonlySet<string>): string {
  if (tables.has(name) || /\W/u.test(name)) return name;

  const named = new RegExp(
    String.raw`(?:from|join)\s+"?(?<table>\w+)"?\s+(?:as\s+)?"?${name}"?\b`,
    "iu",
  );

  return named.exec(statement)?.groups?.["table"] ?? name;
}

interface Planned {
  readonly tables: ReadonlySet<string>;
  readonly under: ReadonlyMap<number, ReadonlyArray<Step>>;
  readonly statement: string;
}

function growingRead(
  pattern: RegExp,
  { detail }: Step,
  statement: string,
  tables: ReadonlySet<string>,
): boolean {
  const name = pattern.exec(detail)?.groups?.["name"];

  return name !== undefined && tables.has(tableOf(name, statement, tables));
}

function scansGrowing(step: Step, statement: string, tables: ReadonlySet<string>): boolean {
  return growingRead(SCANNED, step, statement, tables);
}

function readsGrowing(step: Step, statement: string, tables: ReadonlySet<string>): boolean {
  return growingRead(READ, step, statement, tables);
}

function stepsOf(database: DatabaseSync, statement: string): Planned["under"] | null {
  try {
    const steps = database.prepare(`explain query plan ${statement}`).all();

    return Map.groupBy(z.array(StepSchema).parse(steps), ({ parent }) => parent);
  } catch (error) {
    if (error instanceof Error && UNKNOWN_HERE.test(error.message)) return null;

    throw new Error(`This statement has no plan: ${shapeOf(statement)}`, { cause: error });
  }
}

function listArguments(statement: string, alias: string): ReadonlyArray<string> {
  return [...statement.matchAll(LIST_OPENED)].flatMap(({ 0: opened, index }) => {
    const start = index + opened.length;
    let depth = 1;
    let end = start;

    for (; end < statement.length && depth > 0; end += 1) {
      if (statement[end] === "(") depth += 1;
      if (statement[end] === ")") depth -= 1;
    }

    const isNamed = new RegExp(String.raw`^\s*(?:as\s+)?"?${alias}"?\b`, "iu").test(
      statement.slice(end),
    );

    return isNamed ? [statement.slice(start, end)] : [];
  });
}

function readNames(steps: ReadonlyArray<Step>): ReadonlyArray<string> {
  return steps.flatMap(({ detail }) => {
    const name = READ.exec(detail)?.groups?.["name"];

    return name === undefined ? [] : [name];
  });
}

function names(text: string, tables: ReadonlyArray<string>): boolean {
  return tables.some((table) => new RegExp(String.raw`\b${table}"?\.`, "u").test(text));
}

function isTied(statement: string, table: string, rows: ReadonlyArray<string>): boolean {
  return rows.some((row) =>
    [
      [table, row],
      [row, table],
    ].some(([left = "", right = ""]) =>
      new RegExp(String.raw`\b${left}"?\."?\w+"?\s*=\s*"?${right}"?\.`, "u").test(statement),
    ),
  );
}

function isLookedUp(statement: string, list: string): boolean {
  const value = String.raw`(?:json_extract\(\s*)?"?\b${list}"?\."?(?:value|atom)\b"?(?:\s*,\s*'[^']*'\s*\))?`;

  return new RegExp(String.raw`${value}\s*=|=\s*${value}`, "u").test(statement);
}

interface PerRow {
  readonly rows: ReadonlyArray<string>;
  readonly beside: ReadonlyArray<string>;
  readonly isNested: boolean;
}

function isParsedAgain(statement: string, step: Step, { rows, beside, isNested }: PerRow): boolean {
  const alias = SCANNED.exec(step.detail)?.groups?.["name"] ?? "";
  const lists = listArguments(statement, alias);
  const tied = beside.filter((table) => isTied(statement, table, rows));

  return (
    isLookedUp(statement, alias) &&
    !lists.some((list) => names(list, [...rows, ...tied])) &&
    (isNested || lists.some((list) => names(list, beside) || WRITTEN_OUT.test(list)))
  );
}

function rescansIn({ tables, under, statement }: Planned): ReadonlyArray<string> {
  const found: Array<string> = [];

  const judge = (step: Step, next: Step | undefined, perRow: PerRow | null): void => {
    if (LISTED.test(step.detail)) {
      const looksUp = under.get(step.id)?.some(({ detail }) => detail === LOOKED_UP_IN) === true;

      if (!looksUp) found.push(LIST_DRIVES);

      return;
    }

    if (FUNCTION_TABLE.test(step.detail)) {
      if (next !== undefined && ARGUMENT.test(next.detail)) found.push(LIST_REBUILT);
      else if (perRow !== null && isParsedAgain(statement, step, perRow)) found.push(LIST_PER_ROW);
    } else if (scansGrowing(step, statement, tables)) {
      found.push(`${step.detail}: ${TABLE_SCANNED}`);
    }
  };

  const visit = (
    steps: ReadonlyArray<Step>,
    isNested: boolean,
    outer: ReadonlyArray<string>,
  ): void => {
    const own = readNames(steps);
    const rows = own.length === 0 ? outer : own;

    for (const step of steps) {
      const starts = PER_ROW.test(step.detail);
      const repeats = starts || (isNested && !RUNS_ONCE.test(step.detail));
      const inside = under.get(step.id) ?? [];

      if (starts || (repeats && BRANCH.test(step.detail))) {
        const perRow = starts ? { rows, beside: readNames(inside), isNested } : null;

        for (const [at, child] of inside.entries()) judge(child, inside[at + 1], perRow);
      }

      visit(inside, repeats, rows);
    }
  };

  visit(under.get(0) ?? [], false, []);

  for (const steps of under.values()) {
    for (const [at, step] of steps.entries()) {
      const isRepeated = steps.slice(0, at).some((outer) => readsGrowing(outer, statement, tables));

      if (isRepeated && JOINED_EXISTS.test(step.detail) && scansGrowing(step, statement, tables)) {
        found.push(`${step.detail}: ${TABLE_SCANNED}`);
      }
    }
  }

  return found;
}

function sortedReadsIn({ tables, under, statement }: Planned): ReadonlyArray<string> {
  return [...under.values()].flatMap((steps) =>
    steps.some(({ detail }) => detail === SORTED)
      ? steps
          .filter(({ detail }) => READ.test(detail))
          .slice(0, 1)
          .flatMap((step) =>
            scansGrowing(step, statement, tables) ||
            growingRead(RANGED_SEARCH, step, statement, tables)
              ? [`${step.detail}: ${ALL_SORTED}`]
              : [],
          )
      : [],
  );
}

const QUOTED = /'(?:[^']|'')*'/gu;
const NUMBER = /\b\d+(?:\.\d+)?\b/gu;
const REPEATED = /0(?:, ?0)+/gu;
const REPEATED_ROWS = /\(0\)(?:, ?\(0\))+/gu;

function shapeOf(statement: string): string {
  return statement
    .replaceAll(QUOTED, "0")
    .replaceAll(NUMBER, "0")
    .replaceAll(REPEATED, "0")
    .replaceAll(REPEATED_ROWS, "(0)");
}

function advised(
  database: DatabaseSync,
  statements: ReadonlyArray<string>,
  judge: (planned: Planned) => ReadonlyArray<string>,
): ReadonlyArray<string> {
  const tables = growingTables(database);

  const advice = statements.flatMap((statement) => {
    const under = stepsOf(database, statement);

    return under === null
      ? []
      : judge({ tables, under, statement }).map((found) => `${found}. In: ${shapeOf(statement)}`);
  });

  return [...new Set(advice)];
}

export function rescansOf(database: DatabaseSync, statements: ReadonlyArray<string>) {
  return advised(database, statements, rescansIn);
}

export function sortedReadsOf(database: DatabaseSync, statements: ReadonlyArray<string>) {
  return advised(
    database,
    statements.filter((statement) => LIMITED.test(statement)),
    sortedReadsIn,
  );
}
