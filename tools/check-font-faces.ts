import { existsSync, globSync, readFileSync, statSync } from "node:fs";

import { FACES, STYLE_FACES } from "../design/system/font-faces.ts";
import type { FaceId } from "../design/system/font-faces.ts";
import {
  capProblems,
  faceFileProblems,
  ownFamilyProblems,
  rulesOf,
} from "./check-font-faces-css.ts";
import { smartFaceProblems, smartStacksOf } from "./check-smart-faces.ts";
import { fontMetricsOf } from "./font-metrics.ts";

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
const SMART_SHEET = "../design/system/smart-faces.css";
const SYSTEM_FAMILY = "ui-monospace";
const FALLBACK_SHEET = "../design/system/styles/fallback-faces.css";
const STYLESHEET = /["'](@fontsource(?:-variable)?\/([^/"']+)\/[^"']+\.css)["']/gu;
const OWN_STYLESHEET = /["']\.\/(faces\/([^/"']+)\.css)["']/gu;
const FONT_FAMILY = /font-family:\s*(['"]?)([^;'"]+)\1\s*;/gu;

interface Choice {
  readonly label: string;
  readonly faces: ReadonlyArray<FaceId>;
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

function missingFallbacks(
  choice: Pick<Choice, "label" | "stacks">,
  fallbacks: ReadonlyArray<string>,
): Array<string> {
  return Object.entries(choice.stacks).flatMap(([stack, [first, second = ""]]) =>
    first === SYSTEM_FAMILY || fallbacks.includes(second)
      ? []
      : [
          `${choice.label}: ${stack} names "${second}" after its face, and fallback-faces.css has no such face`,
        ],
  );
}

function stylesheetsOf(face: string, text: string): Array<string> {
  return [
    ...[...text.matchAll(STYLESHEET)].flatMap((match) =>
      match[2] === face ? [`../node_modules/${match[1] ?? ""}`] : [],
    ),
    ...[...text.matchAll(OWN_STYLESHEET)].flatMap((match) =>
      match[2] === face ? [`../design/system/${match[1] ?? ""}`] : [],
    ),
  ];
}

interface FaceReport {
  readonly families: ReadonlyArray<string>;
  readonly problems: ReadonlyArray<string>;
}

function familiesIn(path: string): Array<string> | undefined {
  return existsSync(new URL(path, import.meta.url))
    ? [...readSource(path).matchAll(FONT_FAMILY)].map((match) => match[2] ?? "")
    : undefined;
}

const fileFrom = (sheet: string, path: string) =>
  new URL(path, new URL(path.startsWith(".") ? sheet : "../node_modules/", import.meta.url));

const isFile = (url: URL) => statSync(url, { throwIfNoEntry: false })?.isFile() === true;

function missingFiles(load: string): Array<string> {
  return [...load.matchAll(OWN_STYLESHEET)].flatMap(([, sheet = ""]) => {
    const path = `../design/system/${sheet}`;

    return existsSync(new URL(path, import.meta.url))
      ? faceFileProblems(sheet, readSource(path), (file) => isFile(fileFrom(path, file)))
      : [];
  });
}

function capsOffCentre(face: string, sheet: string): Array<string> {
  if (!existsSync(new URL(sheet, import.meta.url))) return [];

  return capProblems(`Face ${face}`, readSource(sheet), (path) => {
    const file = fileFrom(sheet, path);

    return existsSync(file) ? fontMetricsOf(readFileSync(file)) : null;
  });
}

function declaredFamilies(face: string, load: string, entryImports: string): FaceReport {
  const sheets = [...stylesheetsOf(face, load), ...stylesheetsOf(face, entryImports)];
  const found = sheets.map((sheet) => ({ sheet, families: familiesIn(sheet) }));
  const families = new Set(found.flatMap((entry) => entry.families ?? []));

  const problems = [
    ...missingFiles(load),
    ...sheets.flatMap((sheet) => capsOffCentre(face, sheet)),
    ...[...load.matchAll(STYLESHEET)].flatMap((match) =>
      match[2] === face
        ? []
        : [`Face ${face}: imports ${match[1] ?? ""}, another package's stylesheet`],
    ),
    ...found.flatMap((entry) =>
      entry.families === undefined ? [`Face ${face}: there is no ${entry.sheet}`] : [],
    ),
    ...(sheets.length === 0 ? [`Face ${face}: no stylesheet of the face is imported`] : []),
    ...(families.size > 1
      ? [`Face ${face}: its stylesheets declare ${[...families].join(", ")}`]
      : []),
  ];

  return { families: [...families], problems };
}

const namesFamily = (sheet: string, family: string) =>
  [...sheet.matchAll(/(?<!@font-face\s*\{[^}]*)font(?:-family)?:(?<value>[^;}]*)/gu)].some(
    ({ groups }) => groups?.["value"]?.includes(`"${family}"`) === true,
  );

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
  const isNamed = (family: string) =>
    used.has(family) || OWN_SHEETS.some(({ text }) => namesFamily(text, family));

  return choice.faces.flatMap((face) =>
    (declared[face] ?? []).some((family) => isNamed(family))
      ? []
      : [`${choice.label}: face "${face}" is in none of its stacks and no rule names it`],
  );
}

const OWN_SHEETS = globSync("{web,design/system}/**/*.css", {
  cwd: new URL("../", import.meta.url),
})
  .toSorted()
  .map((path) => ({ path, text: readSource(`../${path}`) }));

function unlistedFaces(listed: ReadonlyArray<string>): Array<string> {
  return OWN_SHEETS.flatMap(({ path, text }) => {
    const sheet = `../${path}`;

    return !/@font-face[^}]*url\(/u.test(text) || sheet === SMART_SHEET || listed.includes(sheet)
      ? []
      : [
          ...faceFileProblems(path, text, (file) => isFile(fileFrom(sheet, file))),
          ...capsOffCentre(path, sheet),
        ];
  });
}

const css = readSource("../design/system/tokens.css").replaceAll(/\/\*[\s\S]*?\*\//gu, "");
const entryImports = readSource("../web/src/main.tsx");
const styles = styleChoices();
const smartStacks = { label: "tokens.css", stacks: smartStacksOf(css) };
const fallbacks = [...readSource(FALLBACK_SHEET).matchAll(FONT_FAMILY)].map(
  (match) => match[2] ?? "",
);

const faces = Object.entries(FACES).map(
  ([face, load]) => [face, declaredFamilies(face, String(load), entryImports)] as const,
);

const declared = Object.fromEntries(faces.map(([face, { families }]) => [face, families]));

const problems = [
  ...faces.flatMap(([, { problems: found }]) => found),
  ...[...css.matchAll(STACK_DECLARATION)].map(
    ([, stack = ""]) => `tokens.css: sets ${stack}, which only a Style file may set`,
  ),
  ...smartFaceProblems({
    tokens: css,
    sheet: readSource(SMART_SHEET),
    hasFile: (path) =>
      statSync(new URL(path, new URL(SMART_SHEET, import.meta.url)), {
        throwIfNoEntry: false,
      })?.isFile() === true,
  }),
  ...unlistedFaces(
    Object.entries(FACES).flatMap(([face, load]) => stylesheetsOf(face, String(load))),
  ),
  ...ownFamilyProblems(OWN_SHEETS, fallbacks),
  ...styles.flatMap((style) => missingStacks(style, STACKS)),
  ...[...styles, smartStacks].flatMap((choice) => missingFallbacks(choice, fallbacks)),
  ...styles.flatMap((choice) => wrongFirstFamilies(choice, declared)),
  ...styles.flatMap((choice) => unusedFaces(choice, declared)),
];

if (problems.length > 0) {
  process.stderr.write(`${problems.join("\n")}\n`);
  process.exit(1);
}

process.stdout.write(
  `Font faces: ${styles.length} Styles match their stacks, ${Object.keys(smartStacks.stacks).length} smart faces match theirs\n`,
);
