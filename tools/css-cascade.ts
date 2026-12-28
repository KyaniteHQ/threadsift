import { segments } from "./check-font-faces-css.ts";

export interface Sheet {
  readonly path: string;
  readonly text: string;
}

export interface Condition {
  readonly attribute: string;
  readonly value: string;
  readonly holds: boolean;
}

export type Compound = ReadonlySet<string>;

export interface Rule {
  readonly path: string;
  readonly selector: string;
  readonly within: string;
  readonly conditions: ReadonlyArray<Condition>;
  readonly around: ReadonlyArray<Compound>;
  readonly last: Compound;
  readonly weight: number;
  readonly order: number;
  readonly declarations: ReadonlyMap<string, string>;
  readonly important: ReadonlySet<string>;
}

export type Place = Pick<Rule, "around" | "last" | "within">;

interface Written {
  readonly text: string;
  readonly weighed: string;
}

const COMMENT = /\/\*[\s\S]*?\*\//gu;
const SIMPLE =
  /::?[\w-]+(?:\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))?|\[[^\]]*\]|[.#](?:[\w-]|\\.)+|[\w-]+|\*/gu;
const ATTRIBUTE = /^\[(?<attribute>[\w-]+)(?:~?="?(?<value>[^"\]]+)"?)?\]$/u;
const ROOT = /^(?::root|\.app|html|\*)$/u;
const SIZE_IN_FONT =
  /(?:^|\s)(?<size>(?:[a-z-]*\((?:[^()]|\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))*\)|[\d.]+[a-z%]+))\s*(?:\/|\s)/u;

function closing(text: string, start: number): number {
  let depth = 1;
  let at = start;

  while (depth > 0 && at < text.length) {
    const char = text.charAt(at++);

    if (char === "(") depth++;
    if (char === ")") depth--;
  }

  return at;
}

function listed(text: string, separator: RegExp): Array<string> {
  const found: Array<string> = [];
  let depth = 0;
  let start = 0;

  for (let at = 0; at < text.length; at++) {
    const char = text.charAt(at);

    if (char === "(" || char === "[") depth++;
    if (char === ")" || char === "]") depth--;

    if (depth === 0 && separator.test(char)) {
      found.push(text.slice(start, at), char);
      start = at + 1;
    }
  }

  return [...found, text.slice(start)].flatMap((each) => {
    const part = each.trim();

    return part === "" ? [] : [part];
  });
}

const selectorsIn = (head: string) => listed(head, /,/u).filter((each) => each !== ",");

function spelledOut({ text, weighed }: Written): Array<Written> {
  const found = /:(?<kind>is|where)\(/u.exec(text);
  const foundWeighed = /:(?:is|where)\(/u.exec(weighed);

  if (found === null || foundWeighed === null) return [{ text, weighed }];

  const from = found.index + found[0].length;
  const to = closing(text, from);
  const weighedTo = closing(weighed, foundWeighed.index + foundWeighed[0].length);

  return selectorsIn(text.slice(from, to - 1)).flatMap((each) =>
    spelledOut({
      text: text.slice(0, found.index) + each + text.slice(to),
      weighed:
        weighed.slice(0, foundWeighed.index) +
        (found.groups?.["kind"] === "is" ? each : "") +
        weighed.slice(weighedTo),
    }),
  );
}

function weightOf(selector: string): number {
  return [...selector.matchAll(SIMPLE)].reduce((total, [part]) => {
    if (part === "*") return total;

    if (part.startsWith("#")) return total + 10_000;

    return total + (/^(?:::|[\w])/u.test(part) ? 1 : 100);
  }, 0);
}

function conditionOf(part: string, holds = true): Array<Condition> {
  const negated = /^:not\((?<given>.*)\)$/u.exec(part)?.groups?.["given"];

  if (negated !== undefined) {
    return selectorsIn(negated).flatMap((each) => conditionOf(each, !holds));
  }

  const { attribute, value } = ATTRIBUTE.exec(part)?.groups ?? {};

  return attribute === undefined || value === undefined ? [] : [{ attribute, value, holds }];
}

function compoundsOf(selector: string): Array<Array<string>> {
  const parts = listed(selector, /[\s>+~]/u);

  return parts.flatMap((part, at) => {
    const isSibling = /^[+~]$/u.test(parts[at + 1] ?? "");

    return /^[>+~]$/u.test(part) || isSibling
      ? []
      : [[...part.matchAll(SIMPLE)].map(([each]) => each)];
  });
}

function isRoot(compound: ReadonlyArray<string>): boolean {
  return compound.every(
    (part) => ROOT.test(part) || conditionOf(part).length > 0 || ATTRIBUTE.test(part),
  );
}

function declarationsIn(body: string): Map<string, string> {
  return new Map(
    segments(body).flatMap(({ head, body: nested }) => {
      const colon = head.indexOf(":");

      if (nested !== undefined || colon <= 0) return [];

      const name = head.slice(0, colon).trim();
      const value = head
        .slice(colon + 1)
        .replace(/!important$/u, "")
        .trim();

      if (name !== "font") return [[name, value] as const];

      const size = SIZE_IN_FONT.exec(value + " ")?.groups?.["size"];

      return [["font-size", size ?? value] as const];
    }),
  );
}

function importantIn(body: string): Set<string> {
  return new Set(
    segments(body).flatMap(({ head, body: nested }) =>
      nested === undefined && /!\s*important$/iu.test(head)
        ? [head.slice(0, head.indexOf(":")).trim()]
        : [],
    ),
  );
}

function ruleOf(path: string, selector: string, body: string, within: string): Array<Rule> {
  const declarations = declarationsIn(body);
  const important = importantIn(body);

  if (declarations.size === 0) return [];

  return spelledOut({ text: selector, weighed: selector }).map(({ text, weighed }) => {
    const compounds = compoundsOf(text);
    const first = compounds.findIndex((compound) => !isRoot(compound));
    const start = first < 0 ? compounds.length : first;
    const own = compounds
      .slice(start)
      .map((compound) => new Set(compound.filter((part) => part !== "*")));

    return {
      path,
      selector: text.replaceAll(/\s+/gu, " "),
      within,
      declarations,
      important,
      weight: weightOf(weighed),
      order: 0,
      conditions: compounds
        .slice(0, start)
        .flatMap((compound) => compound.flatMap((part) => conditionOf(part))),
      around: own.slice(0, -1),
      last: own.at(-1) ?? new Set<string>(),
    };
  });
}

function rulesIn(path: string, css: string, around: string, within: string): Array<Rule> {
  return segments(css).flatMap(({ head, body }) => {
    if (body === undefined || /^@(?:font-face|keyframes|property)/u.test(head)) return [];

    if (head.startsWith("@")) {
      const inside = /^@(?:layer|theme)/u.test(head) ? within : `${within} ${head}`.trim();

      return ruleOf(path, around, body, inside).concat(rulesIn(path, body, around, inside));
    }

    return selectorsIn(head).flatMap((written) => {
      const selector = written.includes("&")
        ? written.replaceAll("&", () => around)
        : `${around} ${written}`.trim();

      return ruleOf(path, selector, body, within).concat(rulesIn(path, body, selector, within));
    });
  });
}

export function rulesOf(sheets: ReadonlyArray<Sheet>): Array<Rule> {
  return sheets
    .flatMap(({ path, text }) => rulesIn(path, text.replaceAll(COMMENT, ""), "", ""))
    .map((rule, order) => Object.assign(rule, { order }));
}

function isPartOf(part: Compound, whole: Compound): boolean {
  return [...part].every((each) => whole.has(each));
}

export function reaches(rule: Rule, { around, last, within }: Place): boolean {
  return (
    (rule.within === "" || rule.within === within) &&
    isPartOf(rule.last, last) &&
    rule.around.every((each) => around.some((outer) => isPartOf(each, outer)))
  );
}

export function winnerOf(rules: ReadonlyArray<Rule>, name: string, place: Place): Rule | undefined {
  let winner: Rule | undefined;

  for (const rule of rules) {
    if (!rule.declarations.has(name) || !reaches(rule, place)) continue;

    if (
      winner === undefined ||
      rule.weight > winner.weight ||
      (rule.weight === winner.weight && rule.order > winner.order)
    ) {
      winner = rule;
    }
  }

  return winner;
}
