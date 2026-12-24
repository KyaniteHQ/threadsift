import { declarationRulesOf, rulesOf } from "./check-font-faces-css.ts";
import type { DeclarationRule } from "./check-font-faces-css.ts";

interface SmartFace {
  readonly family: string;
  readonly file: string;
}

export interface SmartSources {
  readonly tokens: string;
  readonly sheet: string;
  readonly hasFile: (path: string) => boolean;
}

const SMART_FACES: Readonly<Record<string, SmartFace>> = {
  "--f-code": { family: "Geist Hex", file: "./fonts/GeistHex.woff2" },
  "--f-code-inline": { family: "Geist Hex Shortcuts", file: "./fonts/GeistHexShortcuts.woff2" },
  "--f-note": { family: "Geist Markdown", file: "./fonts/GeistMarkdown.woff2" },
};

function withoutComments(css: string): string {
  return css.replaceAll(/\/\*[\s\S]*?\*\//gu, "");
}

function valuesOf({ declarations }: DeclarationRule, wanted: string): string {
  return declarations.flatMap(([name, value]) => (name === wanted ? [value] : [])).join();
}

function facesIn(sheet: string): Array<{ family: string; source: string }> {
  return declarationRulesOf(withoutComments(sheet))
    .filter(({ selectors }) => selectors.includes("@font-face"))
    .map((rule) => ({ family: valuesOf(rule, "font-family"), source: valuesOf(rule, "src") }));
}

export function smartStacksOf(tokens: string): Record<string, ReadonlyArray<string>> {
  return Object.fromEntries(
    rulesOf(withoutComments(tokens), Object.keys(SMART_FACES))
      .filter((rule) => rule.selectors.includes("[data-style]"))
      .flatMap((rule) => rule.stacks),
  );
}

export function smartFaceProblems({ tokens, sheet, hasFile }: SmartSources): Array<string> {
  const stacks = smartStacksOf(tokens);
  const declared = facesIn(sheet);
  const known = new Set(Object.values(SMART_FACES).map(({ family }) => `"${family}"`));

  return [
    ...Object.entries(SMART_FACES).flatMap(([stack, { family, file }]) => {
      const first = stacks[stack]?.[0] ?? "";
      const source = `url("${file}") format("woff2")`;
      const found = declared.filter((face) => face.family === `"${family}"`);
      const claims: ReadonlyArray<readonly [holds: boolean, problem: string]> = [
        [first === family, `tokens.css: ${stack} starts with "${first}", not with "${family}"`],
        [
          found.length === 1 && found[0]?.source === source,
          `smart-faces.css: "${family}" needs one @font-face with src: ${source}`,
        ],
        [hasFile(file), `smart-faces.css: ${file} does not exist`],
      ];

      return claims.flatMap(([holds, problem]) => (holds ? [] : [problem]));
    }),
    ...declared.flatMap((face) =>
      known.has(face.family) ? [] : [`smart-faces.css: no stack takes the face ${face.family}`],
    ),
  ];
}
