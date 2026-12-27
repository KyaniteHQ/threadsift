import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";

type Direction = "past" | "ahead";

const COMPARISON: Readonly<Record<string, 1 | -1>> = {
  "<": 1,
  "<=": 1,
  ">": -1,
  ">=": -1,
  lt: 1,
  lte: 1,
  gt: -1,
  gte: -1,
};

const NOW = /^(?:now|today)(?:Ms)?$/iu;

const PAST_TIME = /(?:At|_at|Since|^since)(?:Ms)?$/u;

const LAST_TIME = /^(?:last|previous|latest|newest)[A-Z]/u;

const PLANNED =
  /^(?:expir|next|retry|due|resum|until|deadline|giveUp|stopAt|endAt|ends|starts)|(?:Expir|Next|Retry|Due|Until|Deadline|Resets|Resumes|Ends|Starts)/u;

const CONSTANT = /^[A-Z][A-Z\d_]*$/u;

const SPAN =
  /ms$|seconds$|minutes$|hours$|days$|span|age$|keep|window|lease|limit|timeout|spacing/iu;

const OPERATOR = /(?:^|[^<>=!])(<=?|>=?)(?![<>=])/u;

const JOINED = /^\s*([+-])\s*$/u;

const SAME_TIME = /^(?:getTime|valueOf|parse|Number|max|round|floor|ceil|trunc)$/u;

const KEEPS_LONGER = "keptLongEnough";

const JOINT = /\b(?:and|or)\b|[()]/giu;

const MAX_DEPTH = 4;

interface Term {
  readonly sign: 1 | -1;
  readonly node: ESTree.Node;
}

interface Age {
  readonly node: ESTree.Node;
  readonly at: number;
  readonly time: string;
  readonly spanned: boolean;
  readonly passesWhen: Direction;
}

function flipped(sign: 1 | -1): 1 | -1 {
  return sign === 1 ? -1 : 1;
}

function initOf(context: Context, node: ESTree.Node): ESTree.Node | null {
  if (node.type !== "Identifier") return null;

  const definition = definitionOf(context, node);

  return definition?.type === "Variable" &&
    definition.node.type === "VariableDeclarator" &&
    definition.node.id.type === "Identifier" &&
    definition.parent?.type === "VariableDeclaration" &&
    definition.parent.kind === "const"
    ? definition.node.init
    : null;
}

function convertedIn(node: ESTree.CallExpression): ESTree.Node | undefined {
  const converts = SAME_TIME.test(nameOf(node.callee));
  const argument = node.arguments.find(({ type }) => type !== "Literal");

  if (!converts || argument !== undefined) return converts ? argument : undefined;

  return node.callee.type === "MemberExpression" ? node.callee.object : undefined;
}

function bare(node: ESTree.Node): ESTree.Node {
  const converted = node.type === "CallExpression" ? convertedIn(node) : undefined;

  if (converted !== undefined) return bare(converted);

  if (
    node.type === "ParenthesizedExpression" ||
    node.type === "ChainExpression" ||
    node.type === "TSNonNullExpression" ||
    node.type === "TSAsExpression"
  ) {
    return bare(node.expression);
  }

  return node.type === "LogicalExpression" && node.operator === "??" ? bare(node.left) : node;
}

function nameOf(node: ESTree.Node): string {
  if (node.type === "Identifier") return node.name;

  return node.type === "MemberExpression" && node.property.type === "Identifier"
    ? node.property.name
    : "";
}

function isNow(node: ESTree.Node): boolean {
  if (node.type === "CallExpression") return isNow(bare(node.callee));

  return (
    NOW.test(nameOf(node)) &&
    !(node.type === "MemberExpression" && nameOf(node.object) === "performance")
  );
}

function termsOf(
  context: Context,
  wrapped: ESTree.Node,
  sign: 1 | -1 = 1,
  depth = 0,
): ReadonlyArray<Term> {
  const node = bare(wrapped);

  if (node.type === "BinaryExpression" && (node.operator === "+" || node.operator === "-")) {
    return [
      ...termsOf(context, node.left, sign, depth),
      ...termsOf(context, node.right, node.operator === "+" ? sign : flipped(sign), depth),
    ];
  }

  const init = isNow(node) || depth > MAX_DEPTH ? null : initOf(context, node);
  const value = init === null ? null : bare(init);

  return value !== null &&
    (value.type === "BinaryExpression" ||
      value.type === "MemberExpression" ||
      value.type === "Identifier" ||
      isNow(value))
    ? termsOf(context, value, sign, depth + 1)
    : [{ sign, node }];
}

function isStoredTime(node: ESTree.Node): boolean {
  const name = nameOf(node);

  return (PAST_TIME.test(name) || LAST_TIME.test(name)) && !PLANNED.test(name);
}

function mayBeTime(node: ESTree.Node): boolean {
  const name = nameOf(node);

  return name !== "" && !CONSTANT.test(name) && !SPAN.test(name) && !PLANNED.test(name);
}

function timeAmong(terms: ReadonlyArray<Term>): Term | undefined {
  const possible = terms.filter(({ node }) => mayBeTime(node));

  return (
    terms.find(({ node }) => isStoredTime(node)) ??
    (possible.length === 1 ? possible[0] : undefined)
  );
}

function ageOf(
  context: Context,
  node: ESTree.Node,
  {
    left,
    right,
    order,
  }: Readonly<{
    left: ReadonlyArray<Term>;
    right: ReadonlyArray<Term>;
    order: 1 | -1;
  }>,
): Age | null {
  const terms = [...left, ...right.map((term) => ({ ...term, sign: flipped(term.sign) }))];
  const now = terms.filter((term) => isNow(term.node));
  const others = terms.filter((term) => !isNow(term.node));
  const time = timeAmong(others);
  const [moment] = now;

  if (moment === undefined || now.length > 1 || time === undefined || time.sign === moment.sign) {
    return null;
  }

  return {
    node,
    at: left[0]?.node.range[0] ?? node.range[0],
    time: context.sourceCode.getText(time.node).replaceAll(/[?!]/gu, ""),
    spanned: others.some((term) => term !== time && term.sign === time.sign),
    passesWhen: time.sign === order ? "past" : "ahead",
  };
}

function placeholders(
  context: Context,
  { quasis, expressions }: ESTree.TemplateLiteral,
  [start, step]: readonly [start: number, step: 1 | -1],
): ReadonlyArray<Term> {
  const joinedBefore = (index: number) => JOINED.exec(quasis[index]?.value.raw ?? "")?.[1];
  let first = start;
  let last = start;

  if (step === 1) while (joinedBefore(last + 1) !== undefined) last += 1;
  else while (joinedBefore(first) !== undefined) first -= 1;

  return expressions
    .slice(Math.max(first, 0), last + 1)
    .flatMap((expression, index) =>
      termsOf(context, expression, index > 0 && joinedBefore(first + index) === "-" ? -1 : 1),
    );
}

function agesInText(context: Context, template: ESTree.TemplateLiteral): ReadonlyArray<Age> {
  return template.quasis.flatMap(({ value }, index) => {
    const compared = OPERATOR.exec(value.raw);
    const order = COMPARISON[compared?.[1] ?? ""];

    if (compared === null || order === undefined) return [];
    if (value.raw.trim() !== compared[1]) return [];

    const age = ageOf(context, template, {
      left: placeholders(context, template, [index - 1, -1]),
      right: placeholders(context, template, [index, 1]),
      order,
    });

    return age === null ? [] : [age];
  });
}

function outermostJoints(sqlText: string): ReadonlySet<string> {
  let depth = 0;
  let outermost = 0;
  let joints = new Set<string>();

  for (const [token] of sqlText.matchAll(JOINT)) {
    if (token === "(") {
      depth += 1;
    } else if (token === ")") {
      depth -= 1;
    } else if (depth === outermost) {
      joints.add(token.toLowerCase());
    }

    if (depth < outermost) {
      outermost = depth;
      joints = new Set();
    }
  }

  return joints;
}

function jointOf(
  condition: ESTree.Node,
  [from, to]: readonly [first: number, last: number],
): "and" | "or" | null {
  if (condition.type === "LogicalExpression") return condition.operator === "||" ? "or" : "and";

  if (condition.type === "TemplateLiteral") {
    const between = condition.quasis.filter(({ range }) => range[0] > from && range[1] <= to);
    const joints = outermostJoints(between.map(({ value }) => value.raw).join(" ? "));

    return joints.has("or") ? "or" : "and";
  }

  const called = condition.type === "CallExpression" ? nameOf(condition.callee) : "";

  return called === "or" || called === "and" ? called : null;
}

function inKeeper(start: ESTree.Node): boolean {
  let node: ESTree.Node | null = start;

  while (node !== null && node.type !== "FunctionDeclaration") node = node.parent;

  return node?.id?.name === KEEPS_LONGER;
}

function guards(age: Age, other: Age): boolean {
  if (other === age || other.time !== age.time) return false;

  const holds = ({ range }: ESTree.Node, { at }: Age) => range[0] <= at && at < range[1];
  let shared: ESTree.Node | null = age.node;

  while (shared !== null && !holds(shared, other)) shared = shared.parent;

  if (shared === null) return false;

  const joint = jointOf(shared, [Math.min(age.at, other.at), Math.max(age.at, other.at)]);

  if (joint === null) return shared.type !== "Program" && !other.spanned;

  return (
    other.passesWhen !== age.passesWhen && joint === (age.passesWhen === "past" ? "or" : "and")
  );
}

export const oneSidedAgeRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a condition about the age of a stored time that gives the wrong answer for as long as that time lies in the future, as it does after the clock was set back.",
    },
    messages: {
      oneSided:
        "After the clock was set back, {{time}} lies in the future, and this condition {{wrong}} until the clock has caught up. Compare it with longAgo (src/core/kernel/sql-expressions.ts) in a query or isLongAgo (src/core/contract/time-units.ts) in code, which also accept a time that far ahead. For a cleanup that deletes the owner's work, use keptLongEnough, which only keeps it longer.",
    },
  },
  createOnce(context) {
    let ages: Array<Age> = [];

    function add(node: ESTree.Node, left: ESTree.Node, right: ESTree.Node, order: 1 | -1): void {
      const age = ageOf(context, node, {
        left: termsOf(context, left),
        right: termsOf(context, right),
        order,
      });

      if (age !== null) ages.push(age);
    }

    return {
      Program() {
        ages = [];
      },
      BinaryExpression(node) {
        const order = COMPARISON[node.operator];

        if (order !== undefined) add(node, node.left, node.right, order);
      },
      CallExpression(node) {
        const order = node.callee.type === "Identifier" ? COMPARISON[node.callee.name] : undefined;
        const [left, right] = node.arguments;

        if (order !== undefined && left !== undefined && right !== undefined) {
          add(node, left, right, order);
        }
      },
      TemplateLiteral(node) {
        ages.push(...agesInText(context, node));
      },
      "Program:exit"() {
        for (const age of ages) {
          if (!age.spanned || inKeeper(age.node)) continue;
          if (ages.some((other) => guards(age, other))) continue;

          context.report({
            node: age.node,
            messageId: "oneSided",
            data: {
              time: age.time,
              wrong: age.passesWhen === "past" ? "stays false" : "stays true",
            },
          });
        }
      },
    };
  },
});
