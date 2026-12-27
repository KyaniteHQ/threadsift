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

export function rulesOf(css: string, names: ReadonlyArray<string>): Array<Rule> {
  return declarationRulesOf(css).map(({ selectors, declarations }) => ({
    selectors,
    stacks: declarations.flatMap(([name, value]) =>
      names.includes(name) ? [[name, familiesOf(value)] as const] : [],
    ),
  }));
}
