import { globSync, readFileSync } from "node:fs";

import { cssProblems } from "./css-rules.ts";

const SHEETS = ["design/system/**/*.css", "web/src/**/*.css", "extension/entrypoints/**/*.css"];
const MARKUP = ["web/src/**/*.tsx", "extension/entrypoints/**/*.tsx"];

const root = new URL("../", import.meta.url);

const sourcesOf = (patterns: ReadonlyArray<string>) =>
  globSync([...patterns], { cwd: root })
    .toSorted()
    .map((path) => ({ path, text: readFileSync(new URL(path, root), "utf8") }));

const sheets = sourcesOf(SHEETS);
const markup = sourcesOf(MARKUP);
const problems = cssProblems(sheets, markup);

if (problems.length > 0) {
  process.stderr.write(`${problems.join("\n")}\n`);
  process.exit(1);
}

process.stdout.write(
  `CSS: the clipping, scrolling, fading, forced colours and overrides of ${String(sheets.length)} stylesheets hold\n`,
);
