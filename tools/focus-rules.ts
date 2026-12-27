interface Source {
  readonly path: string;
  readonly text: string;
}

interface StyleRule {
  readonly path: string;
  readonly selector: string;
  readonly conditions: ReadonlyArray<string>;
  readonly declarations: ReadonlyMap<string, string>;
}

const FOCUS = /:focus(?:-visible|-within)?\b/u;
const STATE =
  /:(?:checked|hover|active|target|indeterminate)\b|\[aria-(?:pressed|checked|selected|current|expanded)/u;
const HEADING_OR_MAIN = /<(?:h[1-6]|main)\b[^>]*>|<\w+\b[^>]*"h[1-6]"[^>]*>/gu;
const QUOTED = /["`]([^"`]*)["`]/gu;

function partsAt(text: string, isEnd: (char: string) => boolean): Array<string> {
  const parts: Array<string> = [];
  let depth = 0;
  let quote = "";
  let part = "";

  for (const char of text) {
    if (quote !== "") {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === "(" || char === "[") {
      depth++;
    } else if (char === ")" || char === "]") {
      depth--;
    }

    if (depth === 0 && quote === "" && isEnd(char)) {
      parts.push(part);
      part = "";
    } else {
      part += char;
    }
  }

  return [...parts, part].flatMap((each) => (each.trim() === "" ? [] : [each.trim()]));
}

function blockEnd(css: string, from: number): number {
  let depth = 0;
  let quote = "";

  for (let at = from; at < css.length; at++) {
    const char = css.charAt(at);

    if (quote !== "") {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === "{") {
      depth++;
    } else if (char === "}") {
      depth--;

      if (depth === 0) return at;
    }
  }

  return css.length;
}

function nested(parents: ReadonlyArray<string>, head: string): Array<string> {
  const own = partsAt(head, (char) => char === ",");

  if (parents.length === 0) {
    return own;
  }

  return parents.flatMap((parent) =>
    own.map((selector) =>
      selector.includes("&") ? selector.replaceAll("&", () => parent) : `${parent} ${selector}`,
    ),
  );
}

function rulesIn(
  path: string,
  css: string,
  parents: ReadonlyArray<string>,
  conditions: ReadonlyArray<string>,
): Array<StyleRule> {
  const rules: Array<StyleRule> = [];
  const declarations = new Map<string, string>();
  let start = 0;
  let at = 0;
  let quote = "";

  const declare = (text: string): void => {
    const colon = text.indexOf(":");

    if (colon > 0) declarations.set(text.slice(0, colon).trim(), text.slice(colon + 1).trim());
  };

  while (at < css.length) {
    const char = css.charAt(at);

    if (quote !== "") {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === ";") {
      declare(css.slice(start, at));
      start = at + 1;
    } else if (char === "{") {
      const head = css.slice(start, at).trim();
      const end = blockEnd(css, at);
      const body = css.slice(at + 1, end);

      if (!head.startsWith("@")) {
        rules.push(...rulesIn(path, body, nested(parents, head), conditions));
      } else if (/^@(?:media|supports|container|layer|scope)\b/u.test(head)) {
        rules.push(...rulesIn(path, body, parents, [...conditions, head]));
      }

      at = end;
      start = end + 1;
    }

    at++;
  }

  declare(css.slice(start));

  return declarations.size === 0
    ? rules
    : [...parents.map((selector) => ({ path, selector, conditions, declarations })), ...rules];
}

function withoutComments(css: string): string {
  return css.replaceAll(/\/\*[\s\S]*?\*\//gu, " ");
}

function compoundsOf(selector: string): Array<string> {
  return partsAt(selector, (char) => /[\s>+~]/u.test(char));
}

function subjectsOf(selector: string): Array<string> {
  const last = compoundsOf(selector).at(-1) ?? "";
  const either = /^:(?:is|where)\((.*)\)(.*)$/su.exec(last);

  return either === null
    ? [last]
    : partsAt(either[1] ?? "", (char) => char === ",").map(
        (each) => `${compoundsOf(each).at(-1) ?? ""}${either[2] ?? ""}`,
      );
}

function insideHas(compound: string): string | null {
  const at = compound.indexOf(":has(");

  if (at < 0) return null;

  return partsAt(compound.slice(at + 4), (char) => char === ".")[0]?.slice(1, -1) ?? null;
}

function plain(compound: string): string {
  return compound.replace(/:has\(.*$/su, "").replaceAll(/:[\w-]+(?:\([^)]*\))?/gu, "");
}

function drawsOutline({ declarations }: StyleRule): boolean {
  const outline = declarations.get("outline");

  return outline !== undefined && !/^(?:none|0)\b/u.test(outline);
}

function dropsOutline({ declarations }: StyleRule): boolean {
  return (
    /^(?:none|0)\b/u.test(declarations.get("outline") ?? "") ||
    declarations.get("outline-style") === "none" ||
    declarations.get("outline-width") === "0"
  );
}

function isShownElsewhere(
  selector: string,
  subject: string,
  drawn: ReadonlyArray<string>,
): boolean {
  const held = insideHas(subject);
  const holder = plain(subject);

  if (held !== null) {
    const focused = compoundsOf(held).at(-1) ?? "";

    return drawn.some(
      (each) => each.includes(holder) && subjectsOf(each).some((last) => last === focused),
    );
  }

  return drawn.some((each) =>
    subjectsOf(each).some((last) => {
      const inner = insideHas(last);

      return (
        inner !== null &&
        FOCUS.test(inner) &&
        plain(compoundsOf(inner).at(-1) ?? "") === holder &&
        (/^[.#[]/u.test(holder) || selector.includes(plain(last)))
      );
    }),
  );
}

function lostFocus(
  rule: StyleRule,
  drawn: ReadonlyArray<string>,
  scriptFocused: ReadonlySet<string>,
): Array<string> {
  if (!dropsOutline(rule)) return [];

  if (rule.conditions.some((each) => /forced-colors:\s*none/u.test(each))) return [];

  return subjectsOf(rule.selector).flatMap((subject) => {
    if (/:not\(:focus-visible\)/u.test(subject) || /::/u.test(subject)) return [];

    const classes = plain(subject).match(/(?<=\.)[\w-]+/gu) ?? [];

    if (classes.length > 0 && classes.every((each) => scriptFocused.has(each))) return [];

    return isShownElsewhere(rule.selector, subject, drawn)
      ? []
      : [
          `${rule.path}: "${rule.selector}" drops the focus outline and nothing draws one in forced colours, which erase shadows and border colours. Set outline-color: transparent, or drop it inside @media (forced-colors: none)`,
        ];
  });
}

function stolenOutline(rule: StyleRule): Array<string> {
  const last = compoundsOf(rule.selector).at(-1) ?? "";

  return drawsOutline(rule) &&
    !FOCUS.test(rule.selector) &&
    STATE.test(last) &&
    !last.includes("::")
    ? [
        `${rule.path}: "${rule.selector}" draws an outline for a state that is not focus, so focus on it cannot be seen. Show the state with a border or a background`,
      ]
    : [];
}

function spokenMark(rule: StyleRule, silent: ReadonlySet<string>): Array<string> {
  const content = rule.declarations.get("content") ?? "none";

  return /^(?:none|normal|""|''|counters?\([^)]*\))$/u.test(content) ||
    content.includes(" / ") ||
    silent.has(rule.selector)
    ? []
    : [
        `${rule.path}: "${rule.selector}" adds a text that a screen reader speaks. Give it an alternative, as in content: "#" / ""`,
      ];
}

export function focusProblems(
  sheets: ReadonlyArray<Source>,
  markup: ReadonlyArray<Source>,
): Array<string> {
  const rules = sheets.flatMap(({ path, text }) => rulesIn(path, withoutComments(text), [], []));
  const drawn = rules.flatMap((rule) => (drawsOutline(rule) ? [rule.selector] : []));
  const silent = new Set(
    rules.flatMap(({ selector, declarations }) =>
      declarations.get("content")?.includes(" / ") === true ? [selector] : [],
    ),
  );
  const scriptFocused = new Set(
    markup.flatMap(({ text }) =>
      [...text.matchAll(HEADING_OR_MAIN)].flatMap(([tag]) =>
        [...tag.matchAll(QUOTED)].flatMap(([, words = ""]) => words.split(/\s+/u)),
      ),
    ),
  );

  return rules.flatMap((rule) =>
    [lostFocus(rule, drawn, scriptFocused), stolenOutline(rule), spokenMark(rule, silent)].flat(),
  );
}
