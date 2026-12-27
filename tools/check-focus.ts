import { focusProblems, sourcesUnder } from "./focus-rules.ts";

const SHEETS = ["web/src/**/*.css", "extension/entrypoints/**/*.css", "design/system/**/*.css"];
const MARKUP = ["web/src/**/*.{ts,tsx}"];

const root = new URL("../", import.meta.url);

const sheets = SHEETS.flatMap((pattern) => sourcesUnder(root, pattern));
const problems = focusProblems(
  sheets,
  MARKUP.flatMap((pattern) => sourcesUnder(root, pattern)),
);

if (problems.length > 0) {
  process.stderr.write(`${problems.join("\n")}\n`);
  process.exit(1);
}

process.stdout.write(
  `Focus: ${String(sheets.length)} stylesheets keep a focus mark in forced colours and speak no decoration\n`,
);
