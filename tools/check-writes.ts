import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { REPOSITORY_ROOT } from "./oxlint/threadsift/shared/bindings.ts";
import { SourceModel } from "./source-model.ts";
import { writeProblems } from "./write-rules.ts";

const [, , root = REPOSITORY_ROOT] = process.argv;

const problems = writeProblems(
  new SourceModel(
    new Map(
      globSync("src/**/*.ts", { cwd: root }).map((path) => [
        path,
        readFileSync(join(root, path), "utf8"),
      ]),
    ),
  ),
);

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
}
