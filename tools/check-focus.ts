import { globSync, readFileSync } from "node:fs";

import { focusProblems } from "./focus-rules.ts";

const SHEETS = ["web/src/**/*.css", "extension/entrypoints/**/*.css", "design/system/**/*.css"];
const MARKUP = ["web/src/**/*.tsx"];

const root = new URL("../", import.meta.url);

const sourcesOf = (patterns: ReadonlyArray<string>) =>
  globSync([...patterns], { cwd: root })
    .toSorted()
    .map((path) => ({ path, text: readFileSync(new URL(path, root), "utf8") }));

const sheets = sourcesOf(SHEETS);
const problems = focusProblems(sheets, sourcesOf(MARKUP));

if (problems.length > 0) {
  process.stderr.write(`${problems.join("\n")}\n`);
  process.exit(1);
}

process.stdout.write(
  `Focus: ${String(sheets.length)} stylesheets keep a focus mark in forced colours and speak no decoration\n`,
);
