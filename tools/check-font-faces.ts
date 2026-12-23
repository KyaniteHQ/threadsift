import { existsSync, readFileSync } from "node:fs";

import { FACES, FONT_FACES, STYLE_FACES } from "../design/system/font-faces.ts";
import type { FaceId } from "../design/system/font-faces.ts";
import { rulesOf } from "./check-font-faces-css.ts";
import type { Rule } from "./check-font-faces-css.ts";

const STACKS = ["--f-display", "--f-ui", "--f-read", "--f-mono"] as const;

const STACK_DECLARATION = new RegExp(`(?:${STACKS.join("|")})\\s*:`, "gu");
const BRAND_STACK = "--f-brand";
const STYLE_STACKS = [...STACKS, BRAND_STACK, "--f-lede", "--f-quote", "--f-day", "--f-points"];
const SYSTEM_FAMILY = "ui-monospace";
const FALLBACK_SHEET = "../design/system/styles/fallback-faces.css";
const BRAND_DECLARATION = /--f-brand\s*:/gu;
const STYLESHEET = /["'](@fontsource(?:-variable)?\/([^/"']+)\/[^"']+\.css)["']/gu;
const FONT_FAMILY = /font-family:\s*(['"]?)([^;'"]+)\1\s*;/gu;

interface Choice {
  readonly label: string;
  readonly faces: ReadonlyArray<FaceId>;
  readonly stacks: Readonly<Record<string, ReadonlyArray<string>>>;
}

function readSource(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

function choicesOf(rules: ReadonlyArray<Rule>): Array<Choice> {
  return Object.entries(FONT_FACES).map(([id, { faces }]) => ({
    label: `Font ${id}`,
    faces,
    stacks: Object.fromEntries(
      rules
        .filter(
          (rule) =>
            rule.selectors.includes("[data-font]") ||
            rule.selectors.includes(`[data-font="${id}"]`),
        )
        .flatMap((rule) => rule.stacks),
    ),
  }));
}

function styleChoices(): Array<Choice> {
  return Object.entries(STYLE_FACES).map(([id, { faces }]) => ({
    label: `Style ${id}`,
    faces,
    stacks: Object.fromEntries(
      rulesOf(readSource(`../design/system/styles/${id}.css`), STYLE_STACKS)
        .filter((rule) => rule.selectors.includes(`[data-style="${id}"]`))
        .flatMap((rule) => rule.stacks),
    ),
  }));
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

function unmodeledStacks(css: string, rules: ReadonlyArray<Rule>): Array<string> {
  const known = new Set([
    ":root",
    "[data-font]",
    ...Object.keys(FONT_FACES).map((id) => `[data-font="${id}"]`),
  ]);

  const modeled = rules
    .filter((rule) => rule.selectors.every((selector) => known.has(selector)))
    .reduce((count, rule) => count + rule.stacks.length, 0);

  const found = css.match(STACK_DECLARATION)?.length ?? 0;

  return found === modeled
    ? []
    : [
        `tokens.css: ${found - modeled} of ${found} font stack declarations sit outside a top-level rule of :root, [data-font] or [data-font="id"], which the check does not model`,
      ];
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

function brandProblems(tokens: string, entry: string): Array<string> {
  const found = tokens.match(BRAND_DECLARATION)?.length ?? 0;
  const onRoot = rulesOf(tokens, [BRAND_STACK]).flatMap((rule) =>
    rule.selectors.join(",") === ":root" ? rule.stacks : [],
  );
  const [first = ""] = onRoot[0]?.[1] ?? [];
  const loaded = [...entry.matchAll(STYLESHEET)].flatMap((hit) => familiesIn(hit[1] ?? "") ?? []);

  if (found !== 1 || onRoot.length !== 1) {
    return [
      `tokens.css: ${String(found)} ${BRAND_STACK} declarations, ${String(onRoot.length)} in a top-level :root rule; the wordmark needs exactly one, on :root, so no Font changes it`,
    ];
  }

  return loaded.includes(first)
    ? []
    : [`tokens.css: main.tsx loads no "${first}" for ${BRAND_STACK}`];
}

const css = readSource("../design/system/tokens.css").replaceAll(/\/\*[\s\S]*?\*\//gu, "");
const entryImports = readSource("../web/src/main.tsx");
const rules = rulesOf(css, STACKS);

const choices = choicesOf(rules);
const styles = styleChoices();
const fallbacks = [...readSource(FALLBACK_SHEET).matchAll(FONT_FAMILY)].map(
  (match) => match[2] ?? "",
);

const faces = Object.entries(FACES).map(
  ([face, load]) => [face, declaredFamilies(face, String(load), entryImports)] as const,
);

const declared = Object.fromEntries(faces.map(([face, { families }]) => [face, families]));

const fontSets = [...choices, ...styles];

const problems = [
  ...faces.flatMap(([, { problems: found }]) => found),
  ...unmodeledStacks(css, rules),
  ...brandProblems(css, entryImports),
  ...choices.flatMap((choice) => missingStacks(choice, STACKS)),
  ...styles.flatMap((style) => missingStacks(style, STYLE_STACKS)),
  ...styles.flatMap((style) => missingFallbacks(style, fallbacks)),
  ...fontSets.flatMap((choice) => wrongFirstFamilies(choice, declared)),
  ...fontSets.flatMap((choice) => unusedFaces(choice, declared)),
];

if (problems.length > 0) {
  process.stderr.write(`${problems.join("\n")}\n`);
  process.exit(1);
}

process.stdout.write(
  `Font faces: ${choices.length} Fonts, the wordmark and ${styles.length} Styles match their stacks\n`,
);
