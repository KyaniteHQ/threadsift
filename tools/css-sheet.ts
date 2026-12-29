export interface Source {
  readonly path: string;
  readonly text: string;
}

export interface Declaration {
  readonly name: string;
  readonly value: string;
  readonly at: string;
  readonly order: number;
}

export interface SheetRule {
  readonly path: string;
  readonly at: string;
  readonly selectors: ReadonlyArray<string>;
  readonly conditions: ReadonlyArray<string>;
  readonly declarations: ReadonlyArray<Declaration>;
}

interface Block {
  readonly head: string;
  readonly from: number;
  readonly body: readonly [from: number, to: number] | null;
}

interface Scope {
  readonly selectors: ReadonlyArray<string>;
  readonly conditions: ReadonlyArray<string>;
}

const COMMENT = /\/\*[\s\S]*?\*\//gu;
const QUOTED = /"[^"]*"|'[^']*'/gu;
const CONDITIONAL = /^@(?:container|layer|media|scope|starting-style|supports)\b/u;
const OPENS = new Set(["(", "["]);
const CLOSES = new Set([")", "]"]);

const blank = (text: string) => text.replaceAll(/[^\n]/gu, " ");

function blocksIn(css: string, shape: string, from: number, to: number): Array<Block> {
  const found: Array<Block> = [];
  let depth = 0;
  let start = from;
  let open = from;

  const push = (end: number, body: Block["body"]) => {
    const raw = css.slice(start, end);
    const head = raw.trim();

    if (head !== "") found.push({ head, from: start + raw.indexOf(head), body });
  };

  for (let at = from; at < to; at++) {
    const char = shape.charAt(at);

    if (char === "{") {
      if (depth === 0) open = at;
      depth++;
    } else if (char === "}") {
      depth--;

      if (depth === 0) {
        push(open, [open + 1, at]);
        start = at + 1;
      }
    } else if (char === ";" && depth === 0) {
      push(at, null);
      start = at + 1;
    }
  }

  push(to, null);

  return found;
}

export function partsOf(text: string, separates: (char: string) => boolean): Array<string> {
  const parts: Array<string> = [];
  let depth = 0;
  let part = "";

  for (const char of text) {
    if (OPENS.has(char)) depth++;
    if (CLOSES.has(char)) depth--;

    if (depth === 0 && separates(char)) {
      parts.push(part.trim());
      part = "";
    } else {
      part += char;
    }
  }

  return [...parts, part.trim()].filter((found) => found !== "");
}

export const listOf = (text: string) => partsOf(text, (char) => char === ",");

export const compoundsOf = (selector: string) => partsOf(selector, (char) => /[\s>+~]/u.test(char));

export function closing(text: string, start: number): number {
  let depth = 1;
  let at = start;

  while (depth > 0 && at < text.length) {
    const char = text.charAt(at++);

    if (char === "(") depth++;
    if (char === ")") depth--;
  }

  return at;
}

const CHOICE = /:(?:is|where)\(/u;

export function variantsOf(selector: string): Array<string> {
  const choice = CHOICE.exec(selector);

  if (choice === null) return [selector];

  const start = choice.index + choice[0].length;
  const end = closing(selector, start);

  return listOf(selector.slice(start, end - 1)).flatMap((option) =>
    variantsOf(selector.slice(0, choice.index) + option + selector.slice(end)),
  );
}

function nested(parents: ReadonlyArray<string>, head: string): Array<string> {
  return listOf(head.replaceAll(/\s+/gu, " ")).flatMap((own) =>
    parents.length === 0
      ? [own]
      : parents.map((parent) =>
          own.includes("&") ? own.replaceAll("&", () => parent) : `${parent} ${own}`,
        ),
  );
}

export function sheetRulesOf({ path, text }: Source): Array<SheetRule> {
  const css = text.replaceAll(COMMENT, blank);
  const shape = css.replaceAll(QUOTED, blank);
  const placeOf = (index: number) => `${path}:${String(css.slice(0, index).split("\n").length)}`;

  const rulesIn = (from: number, to: number, scope: Scope): Array<SheetRule> => {
    const blocks = blocksIn(css, shape, from, to);
    const declarations = blocks.flatMap(({ head, body, from: start }) => {
      const colon = head.indexOf(":");

      return body === null && colon > 0 && !head.startsWith("@")
        ? [
            {
              name: head.slice(0, colon).trim(),
              value: head
                .slice(colon + 1)
                .trim()
                .replaceAll(/\s+/gu, " "),
              at: placeOf(start),
              order: start,
            },
          ]
        : [];
    });
    const own =
      declarations.length === 0 ? [] : [{ path, at: placeOf(from), ...scope, declarations }];

    return [
      ...own,
      ...blocks.flatMap(({ head, body }) => {
        if (body === null) return [];

        if (!head.startsWith("@")) {
          return rulesIn(...body, { ...scope, selectors: nested(scope.selectors, head) });
        }

        return CONDITIONAL.test(head)
          ? rulesIn(...body, { ...scope, conditions: [...scope.conditions, head] })
          : [];
      }),
    ];
  };

  return rulesIn(0, css.length, { selectors: [], conditions: [] });
}
