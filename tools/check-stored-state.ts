import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { z } from "zod";

import {
  DECIDED_WAITS,
  DERIVED_ROWS,
  DUE_JOBS,
  KEPT_BY_TRIGGERS,
  MADE_ROWS,
  SOURCE_OF_NOTHING,
} from "./derived-rows.ts";
import { REPOSITORY_ROOT } from "./oxlint/threadsift/shared/bindings.ts";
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

const graph = writeGraph(new Map(filesAt("src/**/*.ts").map((path) => [path, readAt(path)])));

const TRIGGER_WRITE = /\b(?:INSERT(?:\s+OR\s+\w+)?\s+INTO|UPDATE)\s+`?(?<table>\w+)/giu;

function readAt(path: string): string {
  return readFileSync(join(REPOSITORY_ROOT, path), "utf8");
}

function filesAt(pattern: string): ReadonlyArray<string> {
  return globSync(pattern, { cwd: REPOSITORY_ROOT }).toSorted();
}

function writtenByTriggers(): ReadonlySet<string> {
  using database = new DatabaseSync(":memory:");

  for (const path of filesAt("migrations/*.sql")) database.exec(readAt(path));

  const triggers = z
    .array(z.object({ sql: z.string() }))
    .parse(database.prepare("select sql from sqlite_master where type = 'trigger'").all());
  const written = new Set(
    triggers.flatMap(({ sql }) =>
      Array.from(
        sql.slice(sql.search(/\bBEGIN\b/iu)).matchAll(TRIGGER_WRITE),
        ({ groups }) => groups?.["table"] ?? "",
      ),
    ),
  );

  return new Set([...written].flatMap((name) => graph.tableNames.get(name) ?? []));
}

const derivations = Object.entries(DERIVED_ROWS).flatMap(([table, rows]) =>
  rows.map(({ from, naming, because, unaffected = {}, completedBy, ...to }) => ({
    from,
    to: { table, ...to },
    because,
    unaffected,
    completedBy,
    ...(naming === undefined ? null : { naming }),
  })),
);

const failures = [
  ...derivations.flatMap((derivation) => staleDerived(graph, derivation)),
  ...untoldQueue(graph, DUE_JOBS),
  ...unreadEndTimes(graph),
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
  ...undeclaredHolds(graph, derivations),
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
