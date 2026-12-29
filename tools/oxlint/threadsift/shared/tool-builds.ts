import type { Context, ESTree } from "@oxlint/plugins";

import { bodyOf, childCall, importedCall, importedText, sourceOf } from "./tool-calls.ts";
import { calledMethod, FUNCTIONS, PRINTS, propertyOf, someWithin } from "./tree.ts";

type Node = ESTree.Node;
type Call = ESTree.CallExpression;
type Result = "missing" | "present" | null;

const MAX_DEPTH = 3;
const FILES: ReadonlySet<string> = new Set(["node:fs", "node:fs/promises"]);
const LOOKS: ReadonlySet<string | null> = new Set([
  "access",
  "accessSync",
  "exists",
  "existsSync",
  "glob",
  "globSync",
  "lstat",
  "lstatSync",
  "readdir",
  "readdirSync",
  "stat",
  "statSync",
]);
const IMAGE_LOOKUP = /\bimage (?:exists|inspect)\b|\bmanifest inspect\b/u;
const BUILD =
  /(?:^|[\s/])(?:vite(?:\.js)? build|cf build|(?:docker|podman)(?: buildx)? build|(?:pnpm|npm|yarn)(?: -\S+(?: [^\s-]\S*)?)*(?: run)? build(?::[\w-]+)?)(?=\s|$)|\bbuild\w*\.sh\b/u;
const STARTS_CHILD = /\b(?:execFileSync|execSync|spawnSync|execFile|spawn)\(/u;
const NAMES_BUILD = /["' ]build(?::[\w-]+)?["'`]/u;
const EMPTY: ReadonlySet<unknown> = new Set([0, false, null, undefined]);

const flipped = (result: Result): Result =>
  result === null ? null : result === "missing" ? "present" : "missing";

function wordsOf(context: Context, node: Node): ReadonlyArray<string> {
  const value = sourceOf(context, node);

  if (value.type === "ArrayExpression") {
    return value.elements.flatMap((each) => (each === null ? [] : wordsOf(context, each)));
  }
  if (value.type === "TemplateLiteral") {
    return [value.quasis.map((quasi) => quasi.value.cooked ?? "").join("x")];
  }

  return value.type === "Literal" && typeof value.value === "string" ? [value.value] : [];
}

function commandOf(context: Context, call: Call): string {
  const callee = call.callee.type === "Identifier" ? call.callee.name : "";

  return [callee, ...call.arguments.flatMap((each) => wordsOf(context, each))].join(" ");
}

function runsCommand(context: Context, call: Call, depth = MAX_DEPTH): boolean {
  if (childCall(context, call) !== null) return true;
  if (PRINTS.test(context.sourceCode.getText(call.callee))) return false;

  const body = bodyOf(context, call.callee);

  if (body !== null) {
    return (
      depth > 0 &&
      someWithin(
        body,
        (inner) => inner.type === "CallExpression" && runsCommand(context, inner, depth - 1),
      )
    );
  }

  const text = importedText(context, call.callee);

  return text === "" || STARTS_CHILD.test(text);
}

const known = new WeakMap<Call, Map<number, boolean>>();

function builds(context: Context, call: Call, depth = MAX_DEPTH): boolean {
  const answers = known.get(call) ?? new Map<number, boolean>();
  const answer = answers.get(depth) ?? startsBuild(context, call, depth);

  known.set(call, answers.set(depth, answer));

  return answer;
}

function startsBuild(context: Context, call: Call, depth: number): boolean {
  if (BUILD.test(commandOf(context, call)) && runsCommand(context, call)) return true;

  const body = bodyOf(context, call.callee);

  if (body === null) {
    const text = importedText(context, call.callee);

    return STARTS_CHILD.test(text) && NAMES_BUILD.test(text);
  }

  return depth > 0 && buildsWithin(context, body, depth - 1);
}

function buildsWithin(context: Context, node: Node | null, depth = MAX_DEPTH): boolean {
  return (
    node !== null &&
    someWithin(node, (inner) => inner.type === "CallExpression" && builds(context, inner, depth))
  );
}

function looksUp(context: Context, call: Call): boolean {
  if (LOOKS.has(importedCall(context, call, FILES))) return true;

  return childCall(context, call) !== null && IMAGE_LOOKUP.test(commandOf(context, call));
}

function returnedBy(body: Node): Node | null {
  if (!("body" in body) || body.body === null) return null;

  const block = body.body;

  if (Array.isArray(block) || typeof block !== "object" || !("type" in block)) return null;
  if (block.type !== "BlockStatement") return block;

  let answer: Node | null = null;

  someWithin(block, (inner) => {
    if (inner.type === "ReturnStatement") answer = inner.argument ?? answer;

    return false;
  });

  return answer;
}

function emptiness(operator: string, sides: ReadonlyArray<Node>): boolean | null {
  const side = sides.find(
    (each) =>
      (each.type === "Literal" && EMPTY.has(each.value)) ||
      (each.type === "Identifier" && each.name === "undefined"),
  );

  if (side === undefined) return null;
  if (operator === "===" || operator === "==") return true;

  return operator === "!==" || operator === "!=" || operator === ">" ? false : null;
}

function resultOf(context: Context, node: Node, depth = MAX_DEPTH): Result {
  if (depth === 0) return null;

  const inside = (inner: Node | null): Result =>
    inner === null ? null : resultOf(context, inner, depth - 1);
  const value = sourceOf(context, node);

  if (value.type === "UnaryExpression") {
    return value.operator === "!" ? flipped(inside(value.argument)) : null;
  }
  if (value.type === "LogicalExpression") return inside(value.left) ?? inside(value.right);
  if (value.type === "BinaryExpression") {
    const sides = [value.left, value.right].filter((side) => side.type !== "PrivateIdentifier");
    const isExit = sides.some((side) => propertyOf(side) === "status");
    const empty = emptiness(value.operator, sides);
    const absent = isExit ? empty === false : empty === true;
    const other = sides.map((side) => inside(side)).find((result) => result !== null) ?? null;

    return absent ? flipped(other) : other;
  }
  if (value.type === "MemberExpression") return inside(value.object);
  if (value.type !== "CallExpression") return null;
  if (looksUp(context, value)) return "present";

  const body = bodyOf(context, value.callee);

  if (body !== null) return inside(returnedBy(body));

  return value.callee.type === "MemberExpression" ? inside(value.callee.object) : null;
}

function skippedByBranch(context: Context, node: Node, parent: Node): boolean {
  if (parent.type === "IfStatement" || parent.type === "ConditionalExpression") {
    if (parent.test === node) return false;

    const result = resultOf(context, parent.test);
    const [other, when] =
      parent.consequent === node
        ? [parent.alternate, "missing" as const]
        : [parent.consequent, "present" as const];

    return result === when && !buildsWithin(context, other);
  }
  if (parent.type !== "LogicalExpression" || parent.right !== node) return false;

  return resultOf(context, parent.left) === (parent.operator === "||" ? "present" : "missing");
}

function skippedByFailure(context: Context, node: Node, parent: Node): boolean {
  if (node.type === "CatchClause" && parent.type === "TryStatement") {
    return someWithin(
      parent.block,
      (inner) => inner.type === "CallExpression" && looksUp(context, inner),
    );
  }
  if (parent.type !== "CallExpression" || !FUNCTIONS.has(node.type)) return false;

  return (
    calledMethod(parent) === "catch" &&
    parent.callee.type === "MemberExpression" &&
    resultOf(context, parent.callee.object) === "present"
  );
}

function leaves(context: Context, statement: Node): boolean {
  if (statement.type !== "IfStatement" || statement.alternate !== null) return false;
  if (resultOf(context, statement.test) !== "present") return false;
  if (buildsWithin(context, statement.consequent)) return false;

  return someWithin(
    statement.consequent,
    (inner) =>
      inner.type === "ReturnStatement" ||
      inner.type === "ContinueStatement" ||
      (inner.type === "CallExpression" &&
        propertyOf(inner.callee) === "exit" &&
        inner.arguments.every((each) => each.type === "Literal" && each.value === 0)),
  );
}

function skippedByReturn(context: Context, node: Node, parent: Node): boolean {
  if (parent.type !== "BlockStatement" && parent.type !== "Program") return false;

  const before = parent.body.filter((each) => each.range[1] <= node.range[0]);

  return before.some((each) => leaves(context, each));
}

export function buildsOnlyWhenMissing(context: Context, call: Call): boolean {
  if (!builds(context, call)) return false;

  for (let node: Node = call; node.parent !== null; node = node.parent) {
    const { parent } = node;

    if (
      skippedByBranch(context, node, parent) ||
      skippedByFailure(context, node, parent) ||
      skippedByReturn(context, node, parent)
    ) {
      return true;
    }
  }

  return false;
}
