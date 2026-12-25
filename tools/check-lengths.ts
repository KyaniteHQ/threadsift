import { globSync, readFileSync } from "node:fs";

import { lengthProblems } from "./length-rules.ts";

const SHEETS = [
  "web/src/**/*.css",
  "extension/entrypoints/**/*.css",
  "design/system/components.css",
];
const MARKUP = ["web/src/**/*.tsx", "extension/entrypoints/**/*.tsx"];

const root = new URL("../", import.meta.url);

const sourcesOf = (patterns: ReadonlyArray<string>) =>
  globSync([...patterns], { cwd: root })
    .toSorted()
    .map((path) => ({ path, text: readFileSync(new URL(path, root), "utf8") }));

const sheets = sourcesOf(SHEETS);
const markup = sourcesOf(MARKUP);
const problems = lengthProblems(sheets, markup);

if (problems.length > 0) {
  process.stderr.write(`${problems.join("\n")}\n`);
  process.exit(1);
}

process.stdout.write(
  `Lengths: spacing, positions, font sizes and radii of ${String(sheets.length)} stylesheets and ${String(markup.length)} components come from tokens, and no two files repeat a literal size\n`,
);
