import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "./bindings.ts";
import {
  bindingOf,
  bodyOf,
  holderOf,
  isParameter,
  isSame,
  namesIn,
  reaches,
  receiverNode,
  receiverOf,
  runsUnder,
  sourceOf,
  timersOf,
  unwrapped,
} from "./tool-calls.ts";
import { calledMethod, enclosing, FUNCTIONS, someWithin } from "./tree.ts";

type Node = ESTree.Node;
type Call = ESTree.CallExpression;
const BROWSER_RUNS: ReadonlySet<string | null> = new Set(["launchPersistentContext", "newContext"]);
const CLOSERS: ReadonlySet<string | null> = new Set(["close", "kill"]);
const STARTS_TIMER = /\bsetTimeout\(/u;
const REJECTS = /\breject\(/u;
const PROMISES: ReadonlySet<string> = new Set(["NewExpression"]);

function rejects(context: Context, call: Call): boolean {
  if (call.callee.type !== "Identifier") return false;

  const executor = definitionOf(context, call.callee)?.node;
  const second = executor !== undefined && "params" in executor ? executor.params[1] : undefined;

  return (
    second?.type === "Identifier" &&
    second.name === call.callee.name &&
    executor?.parent?.type !== undefined &&
    PROMISES.has(executor.parent.type)
  );
}

export function opensPage(context: Context, call: Call): boolean {
  const method = calledMethod(call);

  if (BROWSER_RUNS.has(method)) return true;
  if (method !== "newPage" || call.callee.type !== "MemberExpression") return false;

  const object = unwrapped(call.callee.object);

  if (calledMethod(sourceOf(context, object)) === "launch") return true;
  if (object.type !== "Identifier") return false;

  const definition = definitionOf(context, object);
  const named = definition?.name.type === "Identifier" ? definition.name.typeAnnotation : null;

  return (
    named?.typeAnnotation.type === "TSTypeReference" &&
    named.typeAnnotation.typeName.type === "Identifier" &&
    named.typeAnnotation.typeName.name === "Browser"
  );
}

function isDeadline(context: Context, call: Call): boolean {
  if (call.callee.type === "Identifier") {
    const parent = definitionOf(context, call.callee)?.parent;

    if (parent?.type === "ImportDeclaration" && parent.source.value.startsWith(".")) {
      const module = resolve(dirname(context.filename), parent.source.value);
      const text = existsSync(module) ? readFileSync(module, "utf8") : "";

      return STARTS_TIMER.test(text) && REJECTS.test(text);
    }
  }

  const body = bodyOf(context, call.callee);
  const isRace = calledMethod(call) === "race" && receiverOf(call) === "Promise";

  return (
    (isRace || body !== null) &&
    timersOf(context, isRace || body === null ? context.sourceCode.ast : body).some((timer) =>
      reaches(
        context,
        timer.body,
        (inner) => calledMethod(inner) === "reject" || rejects(context, inner),
      ),
    )
  );
}

function deadlinesOver(context: Context, covers: (passed: Node) => boolean): ReadonlyArray<Call> {
  const found: Array<Call> = [];

  someWithin(context.sourceCode.ast, (inner) => {
    if (
      inner.type === "CallExpression" &&
      inner.arguments.some((passed) => covers(bodyOf(context, passed) ?? passed)) &&
      isDeadline(context, inner)
    ) {
      found.push(inner);
    }

    return false;
  });

  return found;
}

function heldBeyond(call: Node): Extract<Node, { type: "Identifier" }> | null {
  const holder = holderOf(call);
  const { parent } = call;

  if (holder !== null || parent === null) return holder;

  return parent.type === "AwaitExpression" ||
    parent.type === "ArrowFunctionExpression" ||
    parent.type === "CallExpression"
    ? heldBeyond(parent)
    : null;
}

function isSameScope(one: Node, other: Node): boolean {
  const scopes = [one, other].map((node) => enclosing(node, FUNCTIONS));
  const [first, second] = scopes;

  return first && second ? isSame(first, second) : first === second;
}

type Ending = "browser" | "late" | null;

export function endingOf(context: Context, call: Call): Ending {
  const opener = bindingOf(context, receiverNode(call));
  const name = heldBeyond(call);
  const holder = bindingOf(context, name);
  const own = new Set([opener, holder]);
  const closes = (inner: Call): boolean => {
    const target = receiverNode(inner);

    if (!CLOSERS.has(calledMethod(inner))) return false;
    if (target?.type !== "Identifier" || isParameter(context, target)) return true;

    const from = sourceOf(context, target);

    return (
      own.has(bindingOf(context, target)) ||
      (from.type === "CallExpression" &&
        holder !== null &&
        bindingOf(context, receiverNode(from)) === holder)
    );
  };
  const timers = timersOf(context).filter(
    ({ start, body }) => runsUnder(context, start, call) && reaches(context, body, closes),
  );
  const opening = deadlinesOver(context, (passed) =>
    reaches(context, passed, (inner) => isSame(inner, call)),
  );
  const isUsedInside = opening.some(
    (outer) => name !== null && outer.range[0] < name.range[0] && name.range[1] < outer.range[1],
  );
  const isUsed =
    timers.length > 0 ||
    isUsedInside ||
    (opening.length > 0 && holder === null) ||
    deadlinesOver(context, (passed) => holder !== null && namesIn(context, passed).has(holder))
      .length > 0;

  if (!isUsed) return "browser";

  const isTimely =
    opening.length > 0 ||
    calledMethod(call) === "launchPersistentContext" ||
    timers.some(
      ({ start, body }) =>
        (start.range[0] < call.range[0] || !isSameScope(start, call)) &&
        reaches(
          context,
          body,
          (inner) =>
            CLOSERS.has(calledMethod(inner)) && bindingOf(context, receiverNode(inner)) === opener,
        ),
    );

  return isTimely ? null : "late";
}
