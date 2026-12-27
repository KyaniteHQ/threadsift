import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { ComparisonFindings } from "./comparison-findings.ts";
import { REPOSITORY_ROOT } from "./oxlint/threadsift/shared/bindings.ts";
import { SourceModel } from "./source-model.ts";
import { SourceWrites } from "./source-writes.ts";
import { WriteFindings } from "./write-findings.ts";

const source = new SourceModel(
  new Map(
    globSync("src/**/*.ts", { cwd: REPOSITORY_ROOT }).map((path) => [
      path,
      readFileSync(join(REPOSITORY_ROOT, path), "utf8"),
    ]),
  ),
);

const writes = new SourceWrites(source);
const findings = [...new WriteFindings(writes).all(), ...new ComparisonFindings(writes).all()];

if (findings.length > 0) {
  console.error(findings.join("\n"));
  process.exitCode = 1;
}
