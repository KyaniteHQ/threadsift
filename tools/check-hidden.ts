import { globSync, readFileSync } from "node:fs";
import { posix } from "node:path";

import { parseSync } from "vite";

import { rulesOf } from "./css-cascade.ts";
import type { Rule, Sheet } from "./css-cascade.ts";

const PAGES = ["index.html", "extension/entrypoints/**/*.html"];
const SHEETS = ["design/system/**/*.css", "web/src/**/*.css", "extension/entrypoints/**/*.css"];
const IMPORT = /@import\s+(?:url\()?["'](?<path>\.[^"']+)["']/gu;
const SCRIPT = /<script\b[^>]*?\ssrc="(?<path>[^"]+)"/gu;
const LINKED = /<link\b[^>]*?\shref="(?<path>[^"]+\.css)"/gu;
const CARRIES = new Set(["ExportAllDeclaration", "ExportNamedDeclaration", "ImportDeclaration"]);
const HIDDEN = "[hidden]";
const COMBINATORS = new Set([" ", ">", "+", "~"]);
const NEGATION = "not(";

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

function importedBy(module: string): Array<string> {
  return parseSync(module, sheetAt(module).text).program.body.flatMap((statement) => {
    if (!CARRIES.has(statement.type) || !("source" in statement)) return [];

    const typeOnly = [
      "importKind" in statement ? statement.importKind : null,
      "exportKind" in statement ? statement.exportKind : null,
    ].includes("type");
    const source = statement.source?.value;

    return !typeOnly && source?.startsWith(".") === true
      ? [posix.join(posix.dirname(module), source)]
      : [];
  });
}

function sheetsOf(page: string): ReadonlySet<string> {
  const from = (path: string) =>
    path.startsWith("/") ? path.slice(1) : posix.join(posix.dirname(page), path);
  const written = (pattern: RegExp) =>
    [...sheetAt(page).text.matchAll(pattern)].map(({ groups }) => from(groups?.["path"] ?? ""));
  const modules = new Set(written(SCRIPT));
  const sheets = new Set<string>();

  if (modules.size === 0) throw new Error(`${page} starts no module`);

  for (const each of written(LINKED)) loaded(each, sheets);

  for (const module of modules) {
    for (const each of importedBy(module)) {
      if (each.endsWith(".css")) loaded(each, sheets);
      else modules.add(each);
    }
  }

  return sheets;
}

function loadedByPages(): Array<ReadonlySet<string>> {
  const pages = PAGES.flatMap((pattern) => globSync(pattern, { cwd: root }));

  if (pages.length === 0) throw new Error("no page of the web app or the Extension was found");

  return pages.map((page) => sheetsOf(page));
}

function outsideBrackets(selector: string, splits: (char: string) => boolean): Array<string> {
  const parts: Array<string> = [];
  let part = "";
  let depth = 0;

  for (const char of selector) {
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;

    if (depth === 0 && splits(char)) {
      parts.push(part);
      part = "";
    } else {
      part += char;
    }
  }

  return [...parts, part];
}

function namesHidden(pseudo: string): boolean {
  return (
    pseudo.startsWith(NEGATION) &&
    outsideBrackets(pseudo.slice(NEGATION.length, -1), (char) => char === ",").some(
      (each) => each.trim() === HIDDEN,
    )
  );
}

function leavesHiddenOut(selector: string): boolean {
  const subject = outsideBrackets(selector, (char) => COMBINATORS.has(char)).findLast(
    (part) => part !== "",
  );

  return outsideBrackets(subject ?? "", (char) => char === ":").some((pseudo) =>
    namesHidden(pseudo),
  );
}

function shows({ selector, declarations }: Rule): boolean {
  const display = declarations.get("display");

  return display !== undefined && display !== "none" && !leavesHiddenOut(selector);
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

  const everywhere = pages.every((page) => rulesForAll.some(({ path }) => page.has(path)));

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

if (paths.length === 0) throw new Error("no stylesheet was found");
const problems = [...new Set(problemsIn(sheets, loadedByPages()))];

if (problems.length > 0) {
  process.stderr.write(
    `${problems.join("\n")}\nOne rule keeps every hidden element hidden: "${HIDDEN} { display: none !important; }" in a stylesheet that every page of the web app and the Extension loads\n`,
  );
  process.exit(1);
}

process.stdout.write(`Hidden: ${String(paths.length)} stylesheets leave a hidden element hidden\n`);
