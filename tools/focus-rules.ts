import { globSync, readFileSync } from "node:fs";

interface Source {
  readonly path: string;
  readonly text: string;
}

export function sourcesUnder(root: URL, pattern: string): Array<Source> {
  const paths = globSync(pattern, { cwd: root }).toSorted();

  if (paths.length === 0) {
    throw new Error(`No file matches ${pattern}, so its focus rules are unchecked`);
  }

  return paths.map((path) => ({ path, text: readFileSync(new URL(path, root), "utf8") }));
}

interface StyleRule {
  readonly path: string;
  readonly selector: string;
  readonly conditions: ReadonlyArray<string>;
  readonly declarations: ReadonlyMap<string, string>;
}

const FOCUS = /:focus(?:-visible|-within)?\b/u;
const STATE = /\[(?!data-(?:style|bp|column|theme)\b)|:(?!:|is\b|where\b|not\b|has\(\[)[a-z]/u;
const TAG = /<(\w[\w.]*)((?:[^<>{}]|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})*)>/gu;
const CLASSES = /\bclassName=(?:"[^"]*"|\{[^}]*\})/u;
const CONTROL = /^(?:a|button|input|select|summary|textarea)$|(?:Button|Input|Link|Select)$/u;
const QUOTED = /["`]([^"`]*)["`]/gu;
const NO_OUTLINE = /^outline-(?:none|0|\[(?:0|none)[^\]]*\])$/u;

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

function outlineOf({ declarations }: StyleRule): "drawn" | "dropped" | null {
  const values = ["outline", "outline-style", "outline-width"].flatMap((name) => {
    const value = declarations.get(name);

    return value === undefined ? [] : [value.replace(/\s*!important$/u, "").toLowerCase()];
  });

  if (values.length === 0) return null;

  if (values.some((value) => /(?:^|\s)(?:none|0(?:[a-z]+|%)?)(?:\s|$)/u.test(value))) {
    return "dropped";
  }

  return declarations.has("outline") ? "drawn" : null;
}

function isOnlyWithoutForcedColors(condition: string): boolean {
  return /forced-colors:\s*none/u.test(condition);
}

function isAlwaysMet(condition: string): boolean {
  return /^@(?:layer|supports)\b|^@media\s*\(\s*forced-colors:\s*active\s*\)$/u.test(condition);
}

function holdsWherever(replacement: StyleRule, { conditions }: StyleRule): boolean {
  return replacement.conditions.every((each) => conditions.includes(each) || isAlwaysMet(each));
}

function partsOf(selector: string): Array<string> {
  return selector.match(/[.#][\w-]+/gu) ?? [];
}

function isInside(container: string, selector: string): boolean {
  const parts = partsOf(container);

  return parts.length > 0 && parts.every((part) => partsOf(selector).includes(part));
}

function ancestorsOf(selector: string): string {
  return compoundsOf(selector).slice(0, -1).join(" ");
}

function marks(replacement: string, selector: string, subject: string): boolean {
  const around = partsOf(ancestorsOf(replacement)).filter((part) => part !== ".app");

  return subjectsOf(replacement).some((last) => {
    const inner = insideHas(last);

    if (inner !== null) {
      const focused = compoundsOf(inner).at(-1) ?? "";
      const holder = plain(focused);

      return (
        FOCUS.test(inner) &&
        holder === plain(subject) &&
        (/^[.#[]/u.test(holder) || isInside(plain(last), selector))
      );
    }

    if (/:focus-within\b/u.test(last)) return isInside(plain(last), ancestorsOf(selector));

    return (
      FOCUS.test(last) &&
      plain(last) !== "" &&
      plain(last) === plain(subject) &&
      around.every((part) => partsOf(selector).includes(part))
    );
  });
}

function isShownElsewhere(
  rule: StyleRule,
  subject: string,
  drawn: ReadonlyArray<StyleRule>,
): boolean {
  const held = insideHas(subject);
  const drawing = drawn.filter((each) => holdsWherever(each, rule));

  if (held !== null) {
    const focused = compoundsOf(held).at(-1) ?? "";
    const holder = plain(subject);

    return drawing.some(
      ({ selector }) =>
        selector.includes(holder) && subjectsOf(selector).some((last) => last === focused),
    );
  }

  return drawing.some(({ selector }) => marks(selector, rule.selector, subject));
}

const DROPPED =
  "drops the focus outline and nothing draws one in forced colours, which erase shadows and border colours";

function lostFocus(
  rule: StyleRule,
  drawn: ReadonlyArray<StyleRule>,
  scriptFocused: ReadonlySet<string>,
): Array<string> {
  if (
    outlineOf(rule) !== "dropped" ||
    rule.conditions.some((each) => isOnlyWithoutForcedColors(each))
  ) {
    return [];
  }

  return subjectsOf(rule.selector).flatMap((subject) => {
    if (/:not\(:focus-visible\)|::/u.test(subject)) return [];

    const classes = plain(subject).match(/(?<=\.)[\w-]+/gu) ?? [];

    if (classes.length > 0 && classes.every((each) => scriptFocused.has(each))) return [];

    return isShownElsewhere(rule, subject, drawn)
      ? []
      : [
          `${rule.path}: "${rule.selector}" ${DROPPED}. Set outline-color: transparent, or drop it inside @media (forced-colors: none)`,
        ];
  });
}

function stolenOutline(rule: StyleRule): Array<string> {
  const last = compoundsOf(rule.selector).at(-1) ?? "";

  return outlineOf(rule) === "drawn" &&
    !FOCUS.test(rule.selector) &&
    STATE.test(last) &&
    !last.includes("::")
    ? [
        `${rule.path}: "${rule.selector}" draws an outline for a state that is not focus, so focus on it cannot be seen. Show the state with a border or a background`,
      ]
    : [];
}

function isSilent({ declarations }: StyleRule): boolean {
  return declarations.get("content")?.includes(" / ") === true;
}

function spokenMark(rule: StyleRule, silent: ReadonlyArray<StyleRule>): Array<string> {
  const content = rule.declarations.get("content") ?? "none";

  return /^(?:none|normal|""|''|counters?\([^)]*\))$/u.test(content) ||
    isSilent(rule) ||
    silent.some((each) => each.selector === rule.selector && holdsWherever(each, rule))
    ? []
    : [
        `${rule.path}: "${rule.selector}" adds a text that a screen reader speaks. Give it an alternative, as in content: "#" / ""`,
      ];
}

interface Tag {
  readonly kind: "control" | "title" | "other";
  readonly classes: ReadonlyArray<string>;
}

function wordsIn(text: string): Array<string> {
  return [...text.matchAll(QUOTED)]
    .flatMap(([, words = ""]) => words.split(/\s+/u))
    .filter((word) => word !== "");
}

function tagsIn(text: string): Array<Tag> {
  return [...text.matchAll(TAG)].map(([, tag = "", attributes = ""]) => {
    if (/^(?:h[1-6]|main)$/u.test(tag)) {
      return { kind: "title", classes: wordsIn(CLASSES.exec(attributes)?.[0] ?? "") };
    }

    if (/="h[1-6]"/u.test(attributes)) return { kind: "title", classes: wordsIn(attributes) };

    return {
      kind: CONTROL.test(tag) || /\btabIndex=\{0\}/u.test(attributes) ? "control" : "other",
      classes: wordsIn(CLASSES.exec(attributes)?.[0] ?? ""),
    };
  });
}

function scriptFocusedIn(tags: ReadonlyArray<Tag>): Set<string> {
  const classesOf = (kind: Tag["kind"]) =>
    tags.flatMap((tag) => (tag.kind === kind ? tag.classes : []));
  const ofControls = new Set(classesOf("control"));

  return new Set(classesOf("title").filter((each) => !ofControls.has(each)));
}

function utilityOf(word: string): string {
  return word.replace(/^(?:[^:[\]]*(?:\[[^\]]*\])?[^:[\]]*:)+/u, "").replaceAll(/^!|!$/gu, "");
}

function lostUtility({ path, text }: Source): Array<string> {
  const headings = [...text.matchAll(TAG)].flatMap(([found, tag = ""]) =>
    /^(?:h[1-6]|main)$/u.test(tag) ? [found] : [],
  );

  return [...text.matchAll(QUOTED)].flatMap(([quoted, words = ""]) => {
    const each = words.split(/\s+/u);
    const dropped = each.find((word) => NO_OUTLINE.test(utilityOf(word)));
    const isDrawn = each.some(
      (word) => /focus/u.test(word) && /^outline(?:-\d+)?$/u.test(utilityOf(word)),
    );

    return dropped === undefined || isDrawn || headings.some((heading) => heading.includes(quoted))
      ? []
      : [
          `${path}: "${dropped}" ${DROPPED}. Use outline-hidden, which keeps an outline in forced colours`,
        ];
  });
}

export function focusProblems(
  sheets: ReadonlyArray<Source>,
  markup: ReadonlyArray<Source>,
): Array<string> {
  const rules = sheets.flatMap(({ path, text }) => rulesIn(path, withoutComments(text), [], []));
  const drawn = rules.filter((rule) => outlineOf(rule) === "drawn");
  const silent = rules.filter((rule) => isSilent(rule));
  const scriptFocused = scriptFocusedIn(markup.flatMap(({ text }) => tagsIn(text)));

  return [
    ...rules.flatMap((rule) =>
      [lostFocus(rule, drawn, scriptFocused), stolenOutline(rule), spokenMark(rule, silent)].flat(),
    ),
    ...markup.flatMap((source) => lostUtility(source)),
  ];
}
