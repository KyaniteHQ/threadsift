import { globSync, readFileSync } from "node:fs";

import { restatedLists } from "./restated-lists.ts";
import { sourceFile } from "./source-scope.ts";
import { unevenStateWrites } from "./state-writes.ts";

const root = new URL("../", import.meta.url);

const sources = globSync(["src/**/*.ts", "web/src/**/*.{ts,tsx}"], { cwd: root })
  .toSorted()
  .map((path) => sourceFile(path, readFileSync(new URL(path, root), "utf8")));

const problems = [...restatedLists(sources), ...unevenStateWrites(sources)];

if (problems.length > 0) {
  process.stderr.write(`${problems.join("\n")}\n`);
  process.exit(1);
}

process.stdout.write(
  `Rules written twice: none in ${String(sources.length)} source files, neither a list of hosts, paths or words nor a move of a row to a state\n`,
);
