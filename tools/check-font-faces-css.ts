import { listOf, partsOf, sheetRulesOf } from "./css-sheet.ts";
import type { Source } from "./css-sheet.ts";
import type { FontMetrics } from "./font-metrics.ts";

type Stack = readonly [name: string, families: ReadonlyArray<string>];

export interface Segment {
  readonly head: string;
  readonly body: string | undefined;
}

type Declaration = readonly [name: string, value: string];

export interface DeclarationRule {
  readonly selectors: ReadonlyArray<string>;
  readonly declarations: ReadonlyArray<Declaration>;
}

export interface Rule {
  readonly selectors: ReadonlyArray<string>;
  readonly stacks: ReadonlyArray<Stack>;
}

export function segments(css: string): Array<Segment> {
  const found: Array<Segment> = [];
  let depth = 0;
  let start = 0;
  let head = "";
  let quote = "";

  for (let at = 0; at < css.length; at++) {
    const char = css.charAt(at);

    if (quote !== "") {
      if (char === quote) quote = "";
    } else if (char === "'" || char === '"') {
      quote = char;
    } else if (char === "{") {
      if (depth === 0) {
        head = css.slice(start, at).trim();
        start = at + 1;
      }

      depth++;
    } else if (char === "}") {
      depth--;

      if (depth === 0) {
        found.push({ head, body: css.slice(start, at) });
        start = at + 1;
      }
    } else if (char === ";" && depth === 0) {
      found.push({ head: css.slice(start, at).trim(), body: undefined });
      start = at + 1;
    }
  }

  const last = css.slice(start).trim();

  return last === "" ? found : [...found, { head: last, body: undefined }];
}

function familiesOf(value: string): Array<string> {
  return value.split(",").map((family) => family.trim().replace(/^(['"])(.*)\1$/u, "$2"));
}

function declarationsIn(body: string): Array<Declaration> {
  return segments(body).flatMap(({ head, body: nested }) => {
    const colon = head.indexOf(":");

    return nested === undefined && colon > 0
      ? [[head.slice(0, colon).trim(), head.slice(colon + 1).trim()] as const]
      : [];
  });
}

export function declarationRulesOf(css: string): Array<DeclarationRule> {
  return segments(css).flatMap(({ head, body }) =>
    body === undefined
      ? []
      : [
          {
            selectors: head.split(",").map((selector) => selector.trim()),
            declarations: declarationsIn(body),
          },
        ],
  );
}

export function faceFileProblems(
  name: string,
  sheet: string,
  hasFile: (path: string) => boolean,
): Array<string> {
  return declarationRulesOf(sheet)
    .filter(({ selectors }) => selectors.includes("@font-face"))
    .flatMap(({ declarations }) => {
      const source = declarations.find(([property]) => property === "src")?.[1] ?? "";
      const files = [...source.matchAll(/url\((["']?)(?<path>[^"')]+)\1\)/gu)].map(
        ({ groups }) => groups?.["path"] ?? "",
      );

      return files.length === 0
        ? [`${name}: an @font-face names no file`]
        : files.flatMap((path) => (hasFile(path) ? [] : [`${name}: ${path} does not exist`]));
    });
}

const CAPS_OFF_CENTRE = 0.1;

function overrideOf({ declarations }: DeclarationRule, name: string): number | undefined {
  const value = declarations.find(([property]) => property === name)?.[1];

  return value?.endsWith("%") === true ? Number(value.slice(0, -1)) / 100 : undefined;
}

export function capProblems(
  name: string,
  sheet: string,
  metricsOf: (path: string) => FontMetrics | null,
): Array<string> {
  const heights = declarationRulesOf(sheet.replaceAll(/\/\*[\s\S]*?\*\//gu, ""))
    .filter(({ selectors }) => selectors.includes("@font-face"))
    .flatMap((face) => {
      const source = face.declarations.find(([property]) => property === "src")?.[1] ?? "";
      const path = /url\((["']?)(?<path>[^"')]+)\1\)/u.exec(source)?.groups?.["path"];
      const metrics = path === undefined ? null : metricsOf(path);

      if (metrics === null) return [];

      const ascent = overrideOf(face, "ascent-override") ?? metrics.ascent;
      const descent = overrideOf(face, "descent-override") ?? metrics.descent;

      return [(metrics.capHeight - ascent + descent) / 2];
    });
  const worst = heights.toSorted((one, other) => Math.abs(other) - Math.abs(one))[0];

  if (worst === undefined) {
    return [
      `${name}: none of its files tells the height of its capitals, so its place in the line is unknown`,
    ];
  }

  return Math.abs(worst) <= CAPS_OFF_CENTRE
    ? []
    : [
        `${name}: its capitals sit ${Math.abs(worst).toFixed(2)}em ${worst > 0 ? "above" : "below"} the middle of the line, so text looks out of line with icons and boxes. Set ascent-override and descent-override in its @font-face`,
      ];
}

export function rulesOf(css: string, names: ReadonlyArray<string>): Array<Rule> {
  return declarationRulesOf(css).map(({ selectors, declarations }) => ({
    selectors,
    stacks: declarations.flatMap(([name, value]) =>
      names.includes(name) ? [[name, familiesOf(value)] as const] : [],
    ),
  }));
}

const GENERIC =
  /^(?:var\(|ui-|system-ui$|(?:sans-serif|serif|monospace|cursive|fantasy|math|emoji|inherit|initial|unset|revert|revert-layer)$)/u;

const plain = (family: string) => family.replace(/^(['"])(.*)\1$/u, "$2");

function listIn(name: string, value: string): Array<string> {
  const [first = "", ...rest] = listOf(value);

  if (name === "font-family") return [first, ...rest].map((family) => plain(family));

  const quoted = /(["'])[^"']+\1$/u.exec(first)?.[0];
  const family = quoted ?? partsOf(first, (char) => char === " ").at(-1) ?? "";

  return [family, ...rest].map((each) => plain(each));
}

const isLoaded = ({ declarations }: DeclarationRule) =>
  declarations.some(([name, value]) => name === "src" && value.includes("url("));

const keepsPlace = (face: DeclarationRule) =>
  !isLoaded(face) ||
  (overrideOf(face, "ascent-override") !== undefined &&
    overrideOf(face, "descent-override") !== undefined);

function steadyFamilies(sheets: ReadonlyArray<Source>): ReadonlySet<string> {
  const faces = sheets.flatMap(({ text }) =>
    declarationRulesOf(text.replaceAll(/\/\*[\s\S]*?\*\//gu, "")).flatMap((rule) =>
      rule.selectors.includes("@font-face")
        ? rule.declarations.flatMap(([name, value]) =>
            name === "font-family" ? [{ family: plain(value), isSteady: keepsPlace(rule) }] : [],
          )
        : [],
    ),
  );
  const late = new Set(faces.flatMap(({ family, isSteady }) => (isSteady ? [] : [family])));

  return new Set(faces.flatMap(({ family }) => (late.has(family) ? [] : [family])));
}

export function ownFamilyProblems(
  sheets: ReadonlyArray<Source>,
  fallbacks: ReadonlyArray<string>,
): Array<string> {
  const steady = steadyFamilies(sheets);

  return sheets
    .flatMap((sheet) => sheetRulesOf(sheet))
    .flatMap(({ declarations }) => declarations)
    .flatMap(({ at, name, value }) => {
      const [first = "", second = ""] = /^font(?:-family)?$/u.test(name) ? listIn(name, value) : [];

      return first === "" || GENERIC.test(first) || steady.has(first) || fallbacks.includes(second)
        ? []
        : [
            `${at}: "${first}" moves the text when it arrives late. Use a --f- stack of the Style, or name its face of fallback-faces.css after it`,
          ];
    });
}
