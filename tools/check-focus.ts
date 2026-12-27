import { globSync, readFileSync } from "node:fs";

import { focusProblems } from "./focus-rules.ts";

const SHEETS = ["web/src/**/*.css", "extension/entrypoints/**/*.css", "design/system/**/*.css"];
const MARKUP = ["web/src/**/*.{ts,tsx}"];

const root = new URL("../", import.meta.url);

const sourcesOf = (pattern: string) => {
  const paths = globSync(pattern, { cwd: root }).toSorted();

  if (paths.length === 0) {
    throw new Error(`No file matches ${pattern}, so its focus rules are unchecked`);
  }

  return paths.map((path) => ({ path, text: readFileSync(new URL(path, root), "utf8") }));
};

const sheets = SHEETS.flatMap((pattern) => sourcesOf(pattern));
const problems = focusProblems(
  sheets,
  MARKUP.flatMap((pattern) => sourcesOf(pattern)),
);

if (problems.length > 0) {
  process.stderr.write(`${problems.join("\n")}\n`);
  process.exit(1);
}

process.stdout.write(
  `Focus: ${String(sheets.length)} stylesheets keep a focus mark in forced colours and speak no decoration\n`,
);
