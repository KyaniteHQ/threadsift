import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { DERIVED_ROWS, DUE_JOBS } from "./derived-rows.ts";
import { REPOSITORY_ROOT } from "./oxlint/threadsift/shared/bindings.ts";
import { staleDerived, unreadEndTimes, untoldQueue } from "./stored-state-rules.ts";
import { writeGraph } from "./write-graph.ts";

const graph = writeGraph(
  new Map(
    globSync("src/**/*.ts", { cwd: REPOSITORY_ROOT }).map((path) => [
      path,
      readFileSync(join(REPOSITORY_ROOT, path), "utf8"),
    ]),
  ),
);

const failures = [
  ...Object.entries(DERIVED_ROWS).flatMap(([table, derivations]) =>
    derivations.flatMap(({ from, because, unaffected = {}, ...to }) =>
      staleDerived(graph, { from, to: { table, ...to }, because, unaffected }),
    ),
  ),
  ...untoldQueue(graph, DUE_JOBS),
  ...unreadEndTimes(graph),
];

if (failures.length === 0) {
  console.log("stored state ok");
} else {
  console.error(failures.join("\n"));
  process.exitCode = 1;
}
