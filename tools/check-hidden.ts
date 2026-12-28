import { globSync, readFileSync } from "node:fs";
import { posix } from "node:path";

import { rulesOf } from "./css-cascade.ts";
import type { Rule, Sheet } from "./css-cascade.ts";

const SHARED = "design/system/";
const PAGES = ["web/src/**/*.{ts,tsx}", "extension/{lib,entrypoints}/**/*.ts"];
const SHEETS = ["design/system/**/*.css", "web/src/**/*.css", "extension/entrypoints/**/*.css"];
const IMPORT = /@import\s+(?:url\()?["'](?<path>\.[^"']+)["']/gu;
const LOADS = /^import\s+["'](?<path>\.[^"']+\.css)["']/gmu;
const HIDDEN = "[hidden]";

const root = new URL("../", import.meta.url);

function sheetAt(path: string): Sheet {
  return { path, text: readFileSync(new URL(path, root), "utf8") };
}

function namedIn(path: string, pattern: RegExp): Array<string> {
  return [...sheetAt(path).text.matchAll(pattern)].map(({ groups }) =>
    posix.join(posix.dirname(path), groups?.["path"] ?? ""),
  );
}

function loaded(path: string, seen: Set<string>): void {
  if (seen.has(path)) return;

  seen.add(path);

  for (const each of namedIn(path, IMPORT)) loaded(each, seen);
}

function loadedByPages(): Array<ReadonlySet<string>> {
  return PAGES.flatMap((pattern) => globSync(pattern, { cwd: root })).flatMap((module) => {
    const sheets = new Set<string>();

    for (const each of namedIn(module, LOADS)) loaded(each, sheets);

    return [...sheets].some((path) => path.startsWith(SHARED)) ? [sheets] : [];
  });
}

function shows({ declarations }: Rule): boolean {
  const display = declarations.get("display");

  return display !== undefined && display !== "none";
}

function hidesAll({ selector, within, declarations, important }: Rule): boolean {
  return (
    selector === HIDDEN &&
    within === "" &&
    declarations.get("display") === "none" &&
    important.has("display")
  );
}

function problemsIn(
  sheets: ReadonlyArray<Sheet>,
  pages: ReadonlyArray<ReadonlySet<string>>,
): Array<string> {
  const rules = rulesOf(sheets);
  const rulesForAll = rules.filter((rule) => hidesAll(rule));

  const everywhere =
    pages.length > 0 && pages.every((page) => rulesForAll.some(({ path }) => page.has(path)));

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
const problems = [...new Set(problemsIn(sheets, loadedByPages()))];

if (problems.length > 0) {
  process.stderr.write(
    `${problems.join("\n")}\nOne rule keeps every hidden element hidden: "${HIDDEN} { display: none !important; }" in a stylesheet that every page of the web app and the Extension loads\n`,
  );
  process.exit(1);
}

process.stdout.write(`Hidden: ${String(paths.length)} stylesheets leave a hidden element hidden\n`);
