import { existsSync, readFileSync } from "node:fs";

import { FACES, STYLE_FACES } from "../design/system/font-faces.ts";
import { declarationRulesOf, rulesOf } from "./check-font-faces-css.ts";

const STACKS = [
  "--f-display",
  "--f-ui",
  "--f-read",
  "--f-mono",
  "--f-brand",
  "--f-lede",
  "--f-quote",
  "--f-day",
  "--f-points",
];

const STACK_DECLARATION = new RegExp(`(${STACKS.join("|")})\\s*:`, "gu");
const SMART_STACKS = ["--f-code", "--f-code-inline", "--f-note"];
const SMART_FOLDER = "../design/system";
const FONT_FILE = /url\("\.(\/[^"]+)"\)/gu;
const SYSTEM_FAMILY = "ui-monospace";
const FALLBACK_SHEET = "../design/system/styles/fallback-faces.css";
const STYLESHEET = /["'](@fontsource(?:-variable)?\/([^/"']+)\/[^"']+\.css)["']/gu;
const FONT_FAMILY = /font-family:\s*(['"]?)([^;'"]+)\1\s*;/gu;

interface Choice {
  readonly label: string;
  readonly faces: ReadonlyArray<string>;
  readonly stacks: Readonly<Record<string, ReadonlyArray<string>>>;
}

function readSource(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

function styleChoices(): Array<Choice> {
  return Object.entries(STYLE_FACES).map(([id, faces]) => ({
    label: `Style ${id}`,
    faces,
    stacks: Object.fromEntries(
      rulesOf(readSource(`../design/system/styles/${id}.css`), STACKS)
        .filter((rule) => rule.selectors.includes(`[data-style="${id}"]`))
        .flatMap((rule) => rule.stacks),
    ),
  }));
}

function smartFamilies(sheet: string): Array<string> {
  return declarationRulesOf(sheet)
    .filter(({ selectors }) => selectors.includes("@font-face"))
    .flatMap(({ declarations }) => declarations)
    .flatMap(([name, value]) => (name === "font-family" ? [value.replaceAll('"', "")] : []));
}

function smartChoice(tokens: string, families: ReadonlyArray<string>): Choice {
  return {
    label: "tokens.css",
    faces: families,
    stacks: Object.fromEntries(
      rulesOf(tokens, SMART_STACKS)
        .filter((rule) => rule.selectors.includes("[data-style]"))
        .flatMap((rule) => rule.stacks),
    ),
  };
}

function missingFiles(sheet: string): Array<string> {
  return [...sheet.matchAll(FONT_FILE)].flatMap(([, path = ""]) =>
    existsSync(new URL(`${SMART_FOLDER}${path}`, import.meta.url))
      ? []
      : [`smart-faces.css: names .${path}, which does not exist`],
  );
}

function missingFallbacks(choice: Choice, fallbacks: ReadonlyArray<string>): Array<string> {
  return Object.entries(choice.stacks).flatMap(([stack, [first, second = ""]]) =>
    first === SYSTEM_FAMILY || fallbacks.includes(second)
      ? []
      : [
          `${choice.label}: ${stack} names "${second}" after its face, and fallback-faces.css has no such face`,
        ],
  );
}

function stylesheetsOf(face: string, text: string): Array<string> {
  return [...text.matchAll(STYLESHEET)].flatMap((match) =>
    match[2] === face ? [match[1] ?? ""] : [],
  );
}

interface FaceReport {
  readonly families: ReadonlyArray<string>;
  readonly problems: ReadonlyArray<string>;
}

function familiesIn(sheet: string): Array<string> | undefined {
  const path = `../node_modules/${sheet}`;

  return existsSync(new URL(path, import.meta.url))
    ? [...readSource(path).matchAll(FONT_FAMILY)].map((match) => match[2] ?? "")
    : undefined;
}

function declaredFamilies(face: string, load: string, entryImports: string): FaceReport {
  const sheets = [...stylesheetsOf(face, load), ...stylesheetsOf(face, entryImports)];
  const found = sheets.map((sheet) => ({ sheet, families: familiesIn(sheet) }));
  const families = new Set(found.flatMap((entry) => entry.families ?? []));

  const problems = [
    ...[...load.matchAll(STYLESHEET)].flatMap((match) =>
      match[2] === face
        ? []
        : [`Face ${face}: imports ${match[1] ?? ""}, another package's stylesheet`],
    ),
    ...found.flatMap((entry) =>
      entry.families === undefined ? [`Face ${face}: node_modules has no ${entry.sheet}`] : [],
    ),
    ...(sheets.length === 0 ? [`Face ${face}: no Fontsource stylesheet is imported`] : []),
    ...(families.size > 1
      ? [`Face ${face}: its stylesheets declare ${[...families].join(", ")}`]
      : []),
  ];

  return { families: [...families], problems };
}

function missingStacks(choice: Choice, stacks: ReadonlyArray<string>): Array<string> {
  return stacks.flatMap((stack) =>
    stack in choice.stacks ? [] : [`${choice.label}: no block sets ${stack}`],
  );
}

function wrongFirstFamilies(
  choice: Choice,
  declared: Readonly<Record<string, ReadonlyArray<string>>>,
): Array<string> {
  const provided = new Set(choice.faces.flatMap((face) => declared[face] ?? []));
  const everyFamily = new Set(Object.values(declared).flat());

  return Object.entries(choice.stacks).flatMap(([stack, families]) => {
    const first = families[0] ?? "";

    if (provided.has(first) || first === SYSTEM_FAMILY) return [];

    return everyFamily.has(first)
      ? [`${choice.label}: ${stack} starts with "${first}", which none of its faces provide`]
      : [`${choice.label}: ${stack} starts with "${first}", which no face declares`];
  });
}

function unusedFaces(
  choice: Choice,
  declared: Readonly<Record<string, ReadonlyArray<string>>>,
): Array<string> {
  const used = new Set(Object.values(choice.stacks).flat());

  return choice.faces.flatMap((face) =>
    (declared[face] ?? []).some((family) => used.has(family))
      ? []
      : [`${choice.label}: face "${face}" is in none of its stacks`],
  );
}

const css = readSource("../design/system/tokens.css").replaceAll(/\/\*[\s\S]*?\*\//gu, "");
const entryImports = readSource("../web/src/main.tsx");
const styles = styleChoices();
const smartSheet = readSource(`${SMART_FOLDER}/smart-faces.css`);
const smart = smartFamilies(smartSheet);
const smartStacks = smartChoice(css, smart);
const choices = [...styles, smartStacks];
const fallbacks = [...readSource(FALLBACK_SHEET).matchAll(FONT_FAMILY)].map(
  (match) => match[2] ?? "",
);

const faces = Object.entries(FACES).map(
  ([face, load]) => [face, declaredFamilies(face, String(load), entryImports)] as const,
);

const declared = Object.fromEntries([
  ...faces.map(([face, { families }]) => [face, families] as const),
  ...smart.map((family) => [family, [family]] as const),
]);

const problems = [
  ...faces.flatMap(([, { problems: found }]) => found),
  ...[...css.matchAll(STACK_DECLARATION)].map(
    ([, stack = ""]) => `tokens.css: sets ${stack}, which only a Style file may set`,
  ),
  ...missingFiles(smartSheet),
  ...styles.flatMap((style) => missingStacks(style, STACKS)),
  ...missingStacks(smartStacks, SMART_STACKS),
  ...choices.flatMap((choice) => missingFallbacks(choice, fallbacks)),
  ...choices.flatMap((choice) => wrongFirstFamilies(choice, declared)),
  ...choices.flatMap((choice) => unusedFaces(choice, declared)),
];

if (problems.length > 0) {
  process.stderr.write(`${problems.join("\n")}\n`);
  process.exit(1);
}

process.stdout.write(
  `Font faces: ${styles.length} Styles match their stacks, ${smart.length} smart faces match theirs\n`,
);
