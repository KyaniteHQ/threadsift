import { globSync, readFileSync } from "node:fs";

import { typeScaleProblems } from "./type-scale.ts";

const paths = globSync(["design/system/**/*.css", "web/src/**/*.css"]).toSorted();
const problems = typeScaleProblems(
  paths.map((path) => ({ path, text: readFileSync(path, "utf8") })),
);

if (problems.length === 0) {
  console.log("type scale: every text keeps its floor, and headings keep their order");
} else {
  console.error(problems.join("\n"));
  process.exitCode = 1;
}
