import { globSync, readFileSync } from "node:fs";
import { posix } from "node:path";

import { rulesOf } from "./css-cascade.ts";
import type { Rule, Sheet } from "./css-cascade.ts";

const SHARED = "design/system/system.css";
const SHEETS = ["design/system/**/*.css", "web/src/**/*.css", "extension/entrypoints/**/*.css"];
const IMPORT = /@import\s+(?:url\()?["'](?<path>\.[^"']+)["']/gu;
const HIDDEN = "[hidden]";

const root = new URL("../", import.meta.url);

function sheetAt(path: string): Sheet {
  return { path, text: readFileSync(new URL(path, root), "utf8") };
}

function loadedBy(path: string, seen: Set<string> = new Set()): Set<string> {
  if (seen.has(path)) return seen;

  seen.add(path);

  for (const { groups } of sheetAt(path).text.matchAll(IMPORT)) {
    loadedBy(posix.join(posix.dirname(path), groups?.["path"] ?? ""), seen);
  }

  return seen;
}

function shows({ declarations }: Rule): boolean {
  const display = declarations.get("display");

  return display !== undefined && display !== "none";
}

function problemsIn(sheets: ReadonlyArray<Sheet>, shared: ReadonlySet<string>): Array<string> {
  const rules = rulesOf(sheets);

  const everywhere = rules.some(
    ({ path, selector, within, declarations, important }) =>
      shared.has(path) &&
      selector === HIDDEN &&
      within === "" &&
      declarations.get("display") === "none" &&
      important.has("display"),
  );

  const guarded = new Set(
    rules.flatMap(({ selector, within, declarations }) =>
      declarations.get("display") === "none" && selector.endsWith(HIDDEN)
        ? [`${within} ${selector.slice(0, -HIDDEN.length)}`]
        : [],
    ),
  );

  return rules
    .filter((rule) => shows(rule))
    .flatMap((rule) => {
      const { path, selector, within, important } = rule;

      if (selector.includes("::")) return [];

      if (everywhere) {
        return important.has("display")
          ? [`${path}: "${selector}" sets an important display, which beats "${HIDDEN}"`]
          : [];
      }

      return guarded.has(`${within} ${selector}`) || guarded.has(` ${selector}`)
        ? []
        : [`${path}: "${selector}" sets display, so it shows an element the page hid`];
    });
}

const paths = SHEETS.flatMap((pattern) => globSync(pattern, { cwd: root })).toSorted();
const sheets = paths.map((path) => sheetAt(path));
const problems = [...new Set(problemsIn(sheets, loadedBy(SHARED)))];

if (problems.length > 0) {
  process.stderr.write(
    `${problems.join("\n")}\nOne rule keeps every hidden element hidden: "${HIDDEN} { display: none !important; }" in a stylesheet that ${SHARED} imports\n`,
  );
  process.exit(1);
}

process.stdout.write(`Hidden: ${String(paths.length)} stylesheets leave a hidden element hidden\n`);
