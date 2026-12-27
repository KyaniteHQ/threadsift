import { segments } from "./check-font-faces-css.ts";
import { pixelsOf } from "./css-lengths.ts";
import type { Tokens } from "./css-lengths.ts";

export interface Sheet {
  readonly path: string;
  readonly text: string;
}

interface Condition {
  readonly attribute: string;
  readonly value: string;
}

type Declaration = readonly [name: string, value: string];

interface Rule {
  readonly path: string;
  readonly selector: string;
  readonly target: string;
  readonly conditions: ReadonlyArray<Condition>;
  readonly declarations: ReadonlyArray<Declaration>;
}

interface Sized {
  readonly rule: Rule;
  readonly role: "title" | "section" | "post" | "text";
  readonly size: string;
}

type Choice = Readonly<Record<string, string>>;

const ROLES = {
  title: /(?:^| )\.(?:rd|pg)-title$/u,
  section: /(?:^| )\.rd-h$/u,
  post: /(?:^| )\.md \.h(?:-\d)?$/u,
} as const;
const LABEL_FLOOR_PX = 12;
const READING_FLOOR_PX = 16;
const READING_SIZE = "var(--t-read)";
const BROWSER_FONTS_PX = [9, 12, 16, 24];
const NARROWEST_PX = 320;
const ROUNDING_PX = 0.01;

const COMMENT = /\/\*[\s\S]*?\*\//gu;
const CONDITION = /\[(?<attribute>data-[\w-]+)(?:~?="?(?<value>[^"\]]+)"?)?\]/gu;
const EXCLUSION = /:not\([^()]*(?:\([^()]*\)[^()]*)*\)/gu;
const ROOTS = /(?<![\w-])(?::root|\.app)(?![\w-])/gu;
const NAME = /--[\w-]+/gu;

function listed(text: string): Array<string> {
  const found: Array<string> = [];
  let depth = 0;
  let start = 0;

  for (let at = 0; at < text.length; at++) {
    const char = text.charAt(at);

    if (char === "(") depth++;
    if (char === ")") depth--;

    if (char === "," && depth === 0) {
      found.push(text.slice(start, at).trim());
      start = at + 1;
    }
  }

  return [...found, text.slice(start).trim()];
}

function declarationsIn(body: string): Array<Declaration> {
  return segments(body).flatMap(({ head, body: nested }) => {
    const colon = head.indexOf(":");

    return nested === undefined && colon > 0
      ? [[head.slice(0, colon).trim(), head.slice(colon + 1).trim()] as const]
      : [];
  });
}

function ruleOf(path: string, selector: string, body: string): Rule {
  const included = selector.replaceAll(EXCLUSION, "");

  return {
    path,
    selector: selector.replaceAll(/\s+/gu, " "),
    declarations: declarationsIn(body),
    conditions: [...included.matchAll(CONDITION)].flatMap(({ groups }) =>
      groups?.["value"] === undefined
        ? []
        : [{ attribute: groups["attribute"] ?? "", value: groups["value"] }],
    ),
    target: included
      .replaceAll(CONDITION, "")
      .replaceAll(ROOTS, "")
      .replaceAll(/\s+/gu, " ")
      .trim(),
  };
}

function rulesIn(path: string, css: string, around: string): Array<Rule> {
  return segments(css).flatMap(({ head, body }) => {
    if (body === undefined || /^@(?:font-face|keyframes|property)/u.test(head)) return [];

    if (head.startsWith("@")) return rulesIn(path, body, around);

    return listed(head).flatMap((written) => {
      const selector = written.includes("&")
        ? written.replaceAll("&", around)
        : `${around} ${written}`.trim();

      return rulesIn(path, body, selector).concat(ruleOf(path, selector, body));
    });
  });
}

function sizedIn(rules: ReadonlyArray<Rule>): Array<Sized> {
  return rules.flatMap((rule) => {
    const size = rule.declarations.findLast(([name]) => name === "font-size")?.[1];

    if (size === undefined) return [];

    const role = (["title", "section", "post"] as const).find((each) =>
      ROLES[each].test(rule.target),
    );

    return [{ rule, size, role: role ?? "text" }];
  });
}

function settersOf(rules: ReadonlyArray<Rule>, sizes: ReadonlyArray<string>): Array<Rule> {
  const roots = rules.filter(({ target }) => target === "");
  const needed = new Set<string>();
  const pending = [...sizes, READING_SIZE];

  for (let value = pending.pop(); value !== undefined; value = pending.pop()) {
    for (const [name] of value.matchAll(NAME)) {
      if (needed.has(name)) continue;

      needed.add(name);
      pending.push(
        ...roots.flatMap(({ declarations }) =>
          declarations.flatMap(([declared, held]) => (declared === name ? [held] : [])),
        ),
      );
    }
  }

  return roots.filter(({ declarations }) => declarations.some(([name]) => needed.has(name)));
}

function choicesOf(setters: ReadonlyArray<Rule>): Array<Choice> {
  const values = new Map<string, Set<string>>();

  for (const { attribute, value } of setters.flatMap(({ conditions }) => conditions)) {
    values.set(attribute, (values.get(attribute) ?? new Set<string>()).add(value));
  }

  const choices: Array<Choice> = [{}];

  for (const [attribute, options] of values) {
    const chosen = choices.flatMap((choice) =>
      [...options].map((value) => Object.assign({ [attribute]: value }, choice)),
    );

    choices.push(...chosen);
  }

  return choices;
}

function tokensUnder(setters: ReadonlyArray<Rule>, choice: Choice): Tokens {
  return new Map(
    setters
      .filter(({ conditions }) =>
        conditions.every(({ attribute, value }) => choice[attribute] === value),
      )
      .toSorted((one, other) => one.conditions.length - other.conditions.length)
      .flatMap(({ declarations }) => declarations.filter(([name]) => name.startsWith("--"))),
  );
}

function appliesUnder({ conditions }: Rule, choice: Choice): boolean {
  return conditions.every(
    ({ attribute, value }) => choice[attribute] === undefined || choice[attribute] === value,
  );
}

function placeOf(choice: Choice, rem: number): string {
  const look = Object.entries(choice).map(
    ([attribute, value]) => `${attribute.slice("data-".length)} ${value}`,
  );

  return `with ${look.join(", ") || "the default Look"} at a browser font of ${String(rem)}px`;
}

const shown = (size: number) => `${size.toFixed(1)}px`;

function problemsOf(
  { role }: Sized,
  size: number,
  section: number,
): Array<readonly [kind: "floor" | "order", problem: string]> {
  const floor = role === "post" ? READING_FLOOR_PX : LABEL_FLOOR_PX;
  const isOver = role === "post" && size > section + ROUNDING_PX;
  const isLess = role === "title" && size < section - ROUNDING_PX;

  return [
    ...(size < floor - ROUNDING_PX ? [["floor", `under ${String(floor)}px`] as const] : []),
    ...(isOver || isLess
      ? [
          [
            "order",
            `${isOver ? "larger" : "smaller"} than the section heading .rd-h (${shown(section)})`,
          ] as const,
        ]
      : []),
  ];
}

function measured(
  sized: ReadonlyArray<Sized>,
  tokens: Tokens,
  rem: number,
): Array<Readonly<{ each: Sized; size: number }>> {
  const root = { rem, em: Number.NaN, width: NARROWEST_PX };
  const read = pixelsOf(READING_SIZE, tokens, root);

  return sized.flatMap((each) => {
    const em = each.role === "post" ? read : Number.NaN;
    const size = pixelsOf(each.size, tokens, { ...root, em });

    return Number.isNaN(size) ? [] : [{ each, size }];
  });
}

export function typeScaleProblems(sheets: ReadonlyArray<Sheet>): Array<string> {
  const rules = sheets.flatMap(({ path, text }) => rulesIn(path, text.replaceAll(COMMENT, ""), ""));
  const sized = sizedIn(rules);
  const setters = settersOf(
    rules,
    sized.map(({ size }) => size),
  );
  const found = new Map<string, string>();
  const roles = new Set<Sized["role"]>();

  for (const choice of choicesOf(setters)) {
    const tokens = tokensUnder(setters, choice);
    const applying = sized.filter(({ rule }) => appliesUnder(rule, choice));

    for (const rem of BROWSER_FONTS_PX) {
      const sizes = measured(applying, tokens, rem);
      const section = Math.max(
        ...sizes.flatMap(({ each, size }) => (each.role === "section" ? [size] : [])),
      );

      for (const { each, size } of sizes) {
        const at = `${each.rule.path}: ${each.rule.selector}`;

        roles.add(each.role);

        for (const [kind, problem] of problemsOf(each, size, section)) {
          const key = `${at} ${kind}`;
          const line = `${at} is ${shown(size)}, ${problem}, ${placeOf(choice, rem)}`;

          found.set(key, found.get(key) ?? line);
        }
      }
    }
  }

  return [
    ...found.values(),
    ...(["title", "section", "post"] as const).flatMap((role) =>
      roles.has(role)
        ? []
        : [`no rule gives the ${role} heading a size: update ROLES in tools/type-scale.ts`],
    ),
  ];
}
