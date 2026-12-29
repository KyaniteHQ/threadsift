import { DatabaseSync } from "node:sqlite";

import { z } from "zod";

import { textsAt } from "../../repository.ts";
import { ownsTable, tableOwners, unnamedTableWrites } from "../tables.ts";
import {
  DECIDED_WAITS,
  DERIVED_ROWS,
  DUE_JOBS,
  KEPT_BY_TRIGGERS,
  MADE_ROWS,
  SOURCE_OF_NOTHING,
} from "./derived-rows.ts";
import {
  mislabelledTriggers,
  staleDerived,
  undeclaredHolds,
  unjudgedColumns,
  unlistedReads,
  unreadEndTimes,
  untoldQueue,
} from "./stored-state-rules.ts";
import { writeGraph } from "./write-graph.ts";

const sources = textsAt("src/**/*.ts");
const graph = writeGraph(sources);

const writable = {
  ...graph,
  tables: new Map([...graph.tables].filter(([table]) => tableOwners[table]?.length !== 0)),
};

const TRIGGER_WRITE = /\b(?:INSERT(?:\s+OR\s+\w+)?\s+INTO|UPDATE)\s+`?(?<table>\w+)/giu;

function ownerProblems(): ReadonlyArray<string> {
  const paths = [...sources.keys()];

  return [
    ...[...graph.tables.keys()].flatMap((table) =>
      tableOwners[table] === undefined
        ? [`${table} has no owner; list the modules that write it in tableOwners`]
        : [],
    ),
    ...Object.entries(tableOwners).flatMap(([table, owners]) =>
      graph.tables.has(table)
        ? owners
            .filter((owner) => !paths.some((path) => ownsTable([owner], path)))
            .map((owner) => `tableOwners lists ${owner} for ${table}, and no module is there`)
        : [`tableOwners lists ${table}, which the schema does not hold`],
    ),
    ...unnamedTableWrites
      .filter((path) => !sources.has(path))
      .map((path) => `unnamedTableWrites lists ${path}, and no module is there`),
  ].map((problem) => `tools/checks/table-owners.json: ${problem}`);
}

function writtenByTriggers(): ReadonlySet<string> {
  using database = new DatabaseSync(":memory:");

  for (const sql of textsAt("migrations/*.sql").values()) database.exec(sql);

  const triggers = z
    .array(z.object({ sql: z.string() }))
    .parse(database.prepare("select sql from sqlite_master where type = 'trigger'").all());
  const targets = new Set(
    triggers.flatMap(({ sql }) =>
      Array.from(
        sql.slice(sql.search(/\bBEGIN\b/iu)).matchAll(TRIGGER_WRITE),
        ({ groups }) => groups?.["table"] ?? "",
      ),
    ),
  );

  return new Set([...targets].flatMap((name) => graph.tableNames.get(name) ?? []));
}

const derivations = Object.entries(DERIVED_ROWS).flatMap(([table, rows]) =>
  rows.map(({ from, naming, because, unaffected = {}, ...to }) => ({
    from,
    to: { table, ...to },
    because,
    unaffected,
    ...(naming === undefined ? null : { naming }),
  })),
);

const failures = [
  ...ownerProblems(),
  ...derivations.flatMap((derivation) => staleDerived(graph, derivation)),
  ...untoldQueue(graph, DUE_JOBS),
  ...unreadEndTimes(writable),
  ...unjudgedColumns(
    graph,
    derivations.flatMap(({ from }) => from),
    SOURCE_OF_NOTHING,
  ),
  ...MADE_ROWS.flatMap(({ table, ...made }) =>
    unlistedReads(graph, {
      ...made,
      to: { table },
      from: derivations.filter(({ to }) => to.table === table).flatMap(({ from }) => from),
    }),
  ),
  ...DECIDED_WAITS.flatMap((decided) =>
    unlistedReads(graph, { ...decided, to: { table: "jobs", columns: ["nextAttemptAt"] } }),
  ),
  ...undeclaredHolds(writable, derivations),
  ...mislabelledTriggers(
    new Set(
      Object.entries(DERIVED_ROWS).flatMap(([table, rows]) =>
        rows === KEPT_BY_TRIGGERS ? [table] : [],
      ),
    ),
    writtenByTriggers(),
  ),
];

if (failures.length === 0) {
  console.log("stored state ok");
} else {
  console.error(failures.join("\n"));
  process.exitCode = 1;
}
