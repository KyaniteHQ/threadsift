import { globSync, readFileSync } from "node:fs";

import { restatedLists } from "./restated-lists.ts";
import { sourceFile } from "./source-scope.ts";

const root = new URL("../", import.meta.url);

const sources = globSync(["src/**/*.ts", "web/src/**/*.{ts,tsx}"], { cwd: root })
  .toSorted()
  .map((path) => sourceFile(path, readFileSync(new URL(path, root), "utf8")));

const problems = restatedLists(sources);

if (problems.length > 0) {
  process.stderr.write(`${problems.join("\n")}\n`);
  process.exit(1);
}

process.stdout.write(`Lists written twice: none in ${String(sources.length)} source files\n`);
