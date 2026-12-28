import type { Context, ESTree } from "@oxlint/plugins";

import {
  ancestorsOf,
  arithmetic,
  calledName,
  constantOf,
  isFunction,
  isWithin,
  methodOf,
  nameOf,
  namedBy,
  readsOf,
  receiverOf,
  resolved,
  unwrapped,
} from "./test-syntax.ts";

type Node = ESTree.Node;

export interface Claim {
  readonly node: ESTree.CallExpression;
  readonly matcher: string;
  readonly negated: boolean;
  readonly subject: Node;
  readonly expected: Node | undefined;
}

const LIST = Symbol("an empty list");

type Held = string | number | boolean | null | undefined | typeof LIST;

export interface Known {
  readonly value: Held;
}

const TRUTH = "toBeTruthy";

const ASSERTS: ReadonlyMap<string, readonly [matcher: string, negated: boolean]> = new Map([
  ["assert", [TRUTH, false]],
  ["ok", [TRUTH, false]],
  ["equal", ["toBe", false]],
  ["strictEqual", ["toBe", false]],
  ["deepEqual", ["toEqual", false]],
  ["deepStrictEqual", ["toEqual", false]],
  ["notEqual", ["toBe", true]],
  ["notStrictEqual", ["toBe", true]],
  ["notDeepEqual", ["toEqual", true]],
  ["notDeepStrictEqual", ["toEqual", true]],
  ["match", ["toMatch", false]],
  ["doesNotMatch", ["toMatch", true]],
]);

const LINKS = new Set(["not", "resolves", "rejects"]);

const EXACT = new Set(["toBe", "toEqual", "toStrictEqual"]);

const FINDS = new Set(["includes", "startsWith", "endsWith", "some", "has", "test"]);

const KEEPS = new Set([
  "filter",
  "map",
  "flatMap",
  "slice",
  "trim",
  "sort",
  "toSorted",
  "toReversed",
  "toLowerCase",
  "replace",
  "replaceAll",
]);

const PASSES_ON = new Set([
  "AwaitExpression",
  "ChainExpression",
  "TSNonNullExpression",
  "TSAsExpression",
]);

const MAX_FLOWS = 4;

function expectedCall(node: Node): ESTree.CallExpression | null {
  if (node.type !== "CallExpression") return null;

  const { callee } = node;
  const name = callee.type === "MemberExpression" ? callee.object : callee;

  return name.type === "Identifier" && name.name === "expect" ? node : null;
}

function subjectIn(node: Node): Node {
  if (!isFunction(node) || node.body === null) return node;

  if (node.body.type !== "BlockStatement") return unwrapped(node.body);

  const [only, second] = node.body.body;

  return second === undefined && only?.type === "ReturnStatement" && only.argument !== null
    ? unwrapped(only.argument)
    : node;
}

export function claimOf(node: ESTree.CallExpression): Claim | null {
  const receiver = receiverOf(node);
  const [first, second] = node.arguments;

  if (receiver === null || (receiver.type === "Identifier" && receiver.name === "assert")) {
    const name = calledName(node) ?? "";
    const known = receiver === null && name !== "assert" ? undefined : ASSERTS.get(name);

    return known === undefined || first === undefined
      ? null
      : { node, matcher: known[0], negated: known[1], subject: first, expected: second };
  }

  const matcher = methodOf(node);
  const links: Array<string> = [];
  let called: Node = receiver;

  while (called.type === "MemberExpression" && LINKS.has(nameOf(called) ?? "")) {
    links.push(nameOf(called) ?? "");
    called = called.object;
  }

  const [subject] = expectedCall(called)?.arguments ?? [];

  return matcher === null || subject === undefined
    ? null
    : {
        node,
        matcher,
        negated: links.includes("not"),
        subject: subjectIn(subject),
        expected: first,
      };
}

function claimAt(node: Node): { readonly claim: Claim; readonly isSubject: boolean } | null {
  const call = node.parent;

  if (call?.type !== "CallExpression") return null;

  const own = claimOf(call);

  if (own !== null && (own.subject === node || own.expected === node)) {
    return { claim: own, isSubject: own.subject === node };
  }

  if (expectedCall(call) === null || call.arguments[0] !== node) return null;

  let matcher: Node | null = call.parent;

  while (matcher?.type === "MemberExpression") matcher = matcher.parent;

  const claim = matcher?.type === "CallExpression" ? claimOf(matcher) : null;

  return claim === null ? null : { claim, isSubject: true };
}

function isEmptyList(node: Node | undefined): boolean {
  return node?.type === "ArrayExpression" && node.elements.length === 0;
}

export function emptyOf(node: Node): Known | null {
  if (isEmptyList(node)) return { value: LIST };

  if (node.type !== "Literal") return null;

  return node.value === 0 || node.value === "" || node.value === false || node.value === null
    ? { value: node.value }
    : null;
}

function compared(operator: string, left: Held, right: Constant): boolean | null {
  if (operator === "===" || operator === "!==") {
    if (right === undefined) return null;

    return (left === right) === (operator === "===");
  }

  if (typeof left !== "number") return null;

  const limit = typeof right === "number" ? right : Infinity;

  if (operator === "<") return left < limit;

  if (operator === "<=") return left <= limit;

  if (operator === ">") return left > limit;

  return operator === ">=" ? left >= limit : null;
}

type Constant = ReturnType<typeof constantOf>;

const MIRRORED: Readonly<Record<string, string>> = { "<": ">", "<=": ">=", ">": "<", ">=": "<=" };

function throughBinary(
  context: Context,
  parent: { readonly left: Node; readonly operator: string; readonly right: Node },
  node: Node,
  { value }: Known,
): Known | null {
  const isLeft = parent.left === node;
  const other = constantOf(context, isLeft ? parent.right : parent.left);

  if (typeof value === "number" && typeof other === "number") {
    const [left, right] = isLeft ? [value, other] : [other, value];
    const sum = arithmetic(parent.operator, left, right);

    if (sum !== undefined) return { value: sum };
  }

  const operator = isLeft ? parent.operator : (MIRRORED[parent.operator] ?? parent.operator);
  const holds = compared(operator, value, other);

  return holds === null ? null : { value: holds };
}

function throughMember(
  parent: ESTree.MemberExpression,
  held: Known,
): readonly [Node, Known] | null {
  const name = nameOf(parent) ?? "";

  if (name === "length" || name === "size") return [parent, { value: 0 }];

  const call = parent.parent;

  if (call.type !== "CallExpression" || call.callee !== parent) return null;

  if (FINDS.has(name)) return [call, { value: false }];

  if (name === "every") return [call, { value: true }];

  return KEEPS.has(name) ? [call, held] : null;
}

function above(
  context: Context,
  node: Node,
  held: Known,
): readonly [node: Node, held: Known] | null {
  const { parent } = node;

  if (parent === null) return null;

  if (PASSES_ON.has(parent.type)) return [parent, held];

  if (parent.type === "UnaryExpression") {
    return parent.operator === "!" ? [parent, { value: !isTruthy(held) }] : null;
  }

  if (parent.type === "LogicalExpression") {
    const decides = parent.operator === "&&" ? !isTruthy(held) : isTruthy(held);

    return decides && parent.operator !== "??" ? [parent, held] : null;
  }

  if (parent.type === "BinaryExpression") {
    const value = throughBinary(context, parent, node, held);

    return value === null ? null : [parent, value];
  }

  return parent.type === "MemberExpression" && held.value !== undefined && held.value !== null
    ? throughMember(parent, held)
    : null;
}

function isTruthy({ value }: Known): boolean {
  return Boolean(value);
}

function holdsFor(context: Context, { matcher, expected }: Claim, held: Known): boolean | null {
  const { value } = held;

  if (matcher === TRUTH) return isTruthy(held);

  if (matcher === "toBeFalsy") return !isTruthy(held);

  if (matcher === "toBeNull") return value === null;

  if (matcher === "toBeUndefined") return value === undefined;

  if (matcher === "toHaveLength") {
    return expected === undefined || (value !== "" && value !== LIST)
      ? null
      : constantOf(context, expected) === 0;
  }

  if (matcher === "toMatch" || matcher === "toContain") return false;

  if (expected === undefined) return null;

  if (EXACT.has(matcher)) {
    const wanted = resolved(context, expected);

    if (value === LIST) return isEmptyList(wanted);

    if (nameOf(wanted) === "undefined") return value === undefined;

    if (wanted.type === "Literal" && wanted.value === null) return value === null;

    const constant = constantOf(context, expected);

    return constant === undefined ? null : value === constant;
  }

  if (typeof value !== "number") return null;

  const limit = constantOf(context, expected);

  if (matcher === "toBeLessThan") return compared("<", value, limit);

  if (matcher === "toBeLessThanOrEqual") return compared("<=", value, limit);

  if (matcher === "toBeGreaterThan") return compared(">", value, limit);

  return matcher === "toBeGreaterThanOrEqual" ? compared(">=", value, limit) : null;
}

function isSubstantial(context: Context, expected: Node | undefined): boolean {
  if (expected === undefined) return false;

  const wanted = resolved(context, expected);

  return (
    emptyOf(wanted) === null &&
    (wanted.type === "ArrayExpression" ||
      wanted.type === "ObjectExpression" ||
      Boolean(constantOf(context, wanted)))
  );
}

function outcomeAt(
  context: Context,
  node: Node,
  held: Known | null,
): ReadonlyArray<boolean> | null {
  const at = claimAt(node);

  if (at === null) return null;

  const { claim, isSubject } = at;

  if (held === null) {
    const fails = isSubject && !claim.negated && isSubstantial(context, claim.expected);

    return fails ? [false] : [];
  }

  if (!isSubject) {
    return held.value === 0 && claim.matcher.startsWith("toBeGreaterThan") && !claim.negated
      ? [true]
      : [];
  }

  const holds = holdsFor(context, claim, held);

  if (holds !== null) return [holds !== claim.negated];

  return claim.negated && EXACT.has(claim.matcher) ? [true] : [];
}

function outcomesOf(
  context: Context,
  node: Node,
  held: Known | null,
  depth = 0,
): ReadonlyArray<boolean> {
  const claimed = outcomeAt(context, node, held);

  if (claimed !== null) return claimed;

  const { parent } = node;

  if (parent === null) return [];

  if (parent.type === "VariableDeclarator") {
    return parent.init === node && depth < MAX_FLOWS
      ? readsOf(context, parent.id).flatMap((read) => outcomesOf(context, read, held, depth + 1))
      : [];
  }

  if (isFunction(parent) && parent.body === node) return outcomesOf(context, parent, held, depth);

  const next = held === null ? null : above(context, node, held);

  if (next !== null) return outcomesOf(context, next[0], next[1], depth);

  return parent.type.endsWith("Expression") ? outcomesOf(context, parent, null, depth) : [];
}

function rootOf(node: Node): Node {
  const bare = unwrapped(node);

  return bare.type === "MemberExpression" ? rootOf(bare.object) : bare;
}

export function passesWithout(context: Context, node: Node, missing: Node, held: Known): boolean {
  const outcomes = outcomesOf(context, node, held);

  if (!outcomes.includes(true) || outcomes.includes(false)) return false;

  const others = readsOf(context, rootOf(missing)).filter((read) => !isWithin(read, node));

  return !others.some((read) => outcomesOf(context, read, { value: undefined }).includes(false));
}

export function claimsReached(context: Context, node: Node, depth = 0): ReadonlyArray<Claim> {
  const outer = [node, ...ancestorsOf(node)];

  for (const each of outer) {
    if (each.type === "CallExpression") {
      const claim =
        claimOf(each) ?? (each.parent === null ? null : claimAt(each.arguments[0] ?? each)?.claim);

      if (claim !== null && claim !== undefined) return [claim];
    }

    const name =
      each.type === "VariableDeclarator" ? each.id : isFunction(each) ? namedBy(each) : null;

    if (name !== null) {
      return depth === MAX_FLOWS
        ? []
        : readsOf(context, name).flatMap((read) => claimsReached(context, read, depth + 1));
    }
  }

  return [];
}
