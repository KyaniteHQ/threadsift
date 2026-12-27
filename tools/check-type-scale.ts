import { globSync, readFileSync } from "node:fs";

import { typeScaleProblems } from "./type-scale.ts";
import type { KnownInversion } from "./type-scale.ts";

const KNOWN: ReadonlyArray<KnownInversion> = [
  { selector: ".rd-title", look: { "data-style": "gallery" }, by: 1 },
  { selector: ".md .h-2", look: { "data-style": "desk", "data-size": "large" }, by: 1.875 },
  { selector: ".md .h-2", look: { "data-style": "field", "data-size": "large" }, by: 3.32 },
];

const paths = globSync(["design/system/**/*.css", "web/src/**/*.css"]).toSorted();
const problems = typeScaleProblems(
  paths.map((path) => ({ path, text: readFileSync(path, "utf8") })),
  KNOWN,
);

if (problems.length === 0) {
  console.log("type scale: every text keeps its floor, and headings keep their order");
} else {
  console.error(problems.join("\n"));
  process.exitCode = 1;
}
