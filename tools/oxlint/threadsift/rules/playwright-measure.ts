import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { nodeReaches } from "../shared/called-source.ts";
import {
  ancestorsOf,
  calledName,
  functionAround,
  initOf,
  isFunction,
  isWithin,
  methodOf,
  outerFunction,
  receiverOf,
  statementOf,
  unwrapped,
  variableOf,
} from "../shared/test-syntax.ts";

type Node = ESTree.Node;

const GEOMETRY = new Set([
  "boundingBox",
  "getBoundingClientRect",
  "scrollTop",
  "scrollLeft",
  "scrollWidth",
  "scrollHeight",
  "offsetTop",
  "offsetLeft",
  "offsetWidth",
  "offsetHeight",
  "clientWidth",
  "clientHeight",
  "scrollX",
  "scrollY",
  "pageXOffset",
  "pageYOffset",
]);

const IMAGE = new Set(["currentSrc", "naturalWidth", "naturalHeight"]);

const MEASURES = new RegExp(String.raw`\b(?:${[...GEOMETRY].join("|")})\b(?!\s*=[^=])`, "u");

const POSITION = /[.{,]\s*(?:x|y|top|left|right|bottom)\b(?!\s*:)/u;

const IN_PAGE = new Set(["evaluate", "evaluateAll", "$eval", "$$eval"]);

const ACTS =
  /\.(?:click|dblclick|press|pressSequentially|type|tap|fill|clear|check|uncheck|setChecked|hover|focus|blur|dragTo|selectOption|setInputFiles|dispatchEvent|goto|reload|goBack|goForward|runFor|fastForward)\(/u;

const SETTLES = /^(?:expect\b|[\w.]+\.(?:waitFor\w*|promise)\b|\w+$)/u;

const ENDS_SETTLED = /\bawait\s+(?:expect\b|[\w.]+\.waitFor\w*\()(?:(?!\bawait\b)[\s\S])*$/u;

const FONTS_READY = /(?<!\bvoid\s[\w.]*)\bfonts\.ready\b/u;

const DECODED = /(?<!\bvoid\s[\w.]*)\.decode\(/u;

const RETRIES = new Set(["poll", "toPass"]);

const MAX_CALLERS = 3;

interface LayoutRead {
  readonly node: Node;
  readonly name: string;
}

interface Wait {
  readonly wanted: RegExp;
  readonly awaits: ReadonlyArray<ESTree.AwaitExpression>;
}

const BRANCHES = new Set([
  "IfStatement",
  "ConditionalExpression",
  "LogicalExpression",
  "ForStatement",
  "ForOfStatement",
  "ForInStatement",
  "WhileStatement",
  "SwitchCase",
  "TryStatement",
]);

function isOnPath(step: Node, node: Node, wanted: RegExp): boolean {
  const above = [step, ...ancestorsOf(step)];

  return above.every((parent, at) => {
    const child = above[at - 1];

    if (child === undefined || isWithin(node, child)) return true;

    if (isFunction(parent)) return false;

    if (!BRANCHES.has(parent.type)) return true;

    if (parent.type === "ForOfStatement" && wanted === DECODED) return true;

    return (
      ("test" in parent && parent.test === child) ||
      (parent.type === "LogicalExpression" && parent.left === child) ||
      (parent.type === "TryStatement" && parent.handler !== child)
    );
  });
}

function awaitedNames(argument: Node): ReadonlyArray<Node> {
  if (argument.type === "Identifier") return [argument];

  const [list] =
    calledName(argument) === "all" && argument.type === "CallExpression" ? argument.arguments : [];

  return list?.type === "ArrayExpression"
    ? list.elements.flatMap((each) => (each?.type === "Identifier" ? [each] : []))
    : [];
}

function waitsFor(context: Context, argument: Node, wanted: RegExp): boolean {
  return (
    nodeReaches(context, argument, wanted) ||
    awaitedNames(argument).some((name) => {
      const init = initOf(context, name);

      return init !== null && nodeReaches(context, init, wanted);
    })
  );
}

function isRetried(node: Node): boolean {
  return ancestorsOf(node).some((each) => {
    if (RETRIES.has(methodOf(each) ?? "")) return true;

    return each.type === "CallExpression" && each.parent.type === "MemberExpression"
      ? RETRIES.has(methodOf(each.parent.parent) ?? "")
      : false;
  });
}

function followsInChain(context: Context, node: Node, wanted: RegExp): boolean {
  return ancestorsOf(node).some((each) => {
    const receiver =
      each.type === "CallExpression" && methodOf(each) === "then" ? receiverOf(each) : null;

    return receiver !== null && !isWithin(node, receiver) && nodeReaches(context, receiver, wanted);
  });
}

function waitedBefore(
  context: Context,
  node: Node,
  outer: Node,
  { wanted, awaits }: Wait,
): boolean {
  return (
    followsInChain(context, node, wanted) ||
    awaits.some(
      (each) =>
        each.range[1] <= node.range[0] &&
        isWithin(each, outer) &&
        isOnPath(each, node, wanted) &&
        waitsFor(context, each.argument, wanted),
    )
  );
}

function nameOf(outer: Node): Node | null {
  if (outer.type === "FunctionDeclaration") return outer.id;

  return outer.parent?.type === "VariableDeclarator" ? outer.parent.id : null;
}

function usesOf(context: Context, name: Node): Array<Node> {
  return (variableOf(context, name)?.references ?? []).flatMap(({ identifier }) =>
    identifier.parent?.type === "VariableDeclarator" ? [] : [identifier],
  );
}

function isReady(context: Context, node: Node, wait: Wait, depth = 0): boolean {
  if (isRetried(node)) return true;

  const outer = outerFunction(node);

  if (outer === null) return false;

  if (waitedBefore(context, node, outer, wait)) return true;

  if (depth === MAX_CALLERS) return false;

  return ancestorsOf(node).some((each) => {
    const name = isFunction(each) ? nameOf(each) : null;
    const uses = name === null ? [] : usesOf(context, name);

    return uses.length > 0 && uses.every((use) => isReady(context, use, wait, depth + 1));
  });
}

function isWritten(node: Node): boolean {
  return (
    node.parent?.type === "AssignmentExpression" &&
    node.parent.left === node &&
    node.parent.operator === "="
  );
}

function isInPage(node: Node): boolean {
  return ancestorsOf(node).some((each) => IN_PAGE.has(methodOf(each) ?? ""));
}

function dependentsOf(context: Context, step: Node, found = new Set<Node>()): ReadonlySet<Node> {
  const statement = statementOf(step);

  if (found.has(statement)) return found;

  found.add(statement);

  if (statement.type !== "VariableDeclaration") return found;

  for (const variable of context.sourceCode.getScope(statement).variables) {
    const isDeclaredHere = variable.identifiers.some((each) => isWithin(each, statement));

    for (const { identifier } of isDeclaredHere ? variable.references : []) {
      if (!isWithin(identifier, statement)) dependentsOf(context, identifier, found);
    }
  }

  return found;
}

function isCollected(trip: Node): boolean {
  const around = functionAround(trip);

  return (
    methodOf(trip.parent) === "push" &&
    ancestorsOf(trip).some(
      (each) => /^(?:For|While|DoWhile)/u.test(each.type) && functionAround(each) === around,
    )
  );
}

function comparesPositions(context: Context, trip: Node): boolean {
  const around = functionAround(trip);

  return (
    around !== null &&
    POSITION.test(context.sourceCode.getText(around).slice(trip.range[0] - around.range[0]))
  );
}

function readsApart(context: Context, argument: Node): boolean {
  const all = unwrapped(argument);
  const [list] = all.type === "CallExpression" && calledName(all) === "all" ? all.arguments : [];

  if (list === undefined) return false;

  if (list.type !== "ArrayExpression") return nodeReaches(context, list, MEASURES);

  const measured = list.elements.filter(
    (each) => each !== null && nodeReaches(context, each, MEASURES),
  );

  return measured.length > 1;
}

export const playwrightMeasureRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a layout or image read of a browser test that runs before the fonts or the images are ready, while the page still changes, or in two parts that are then compared.",
    },
    messages: {
      fonts:
        "A web font that loads after this read moves the layout, so the number depends on timing. Await document.fonts.ready in this function first, or read it inside expect.poll.",
      image:
        "The browser picks and loads an image after the page shows, so this read depends on timing. Await image.decode() first, or read it inside expect.poll.",
      moving:
        "The step before this read starts a change of the page, and nothing waits until it is done. Read inside expect.poll, or expect what the change shows first.",
      split:
        "The page can move between two reads of its layout. Read both places in one evaluate and compare them there, or read them together inside expect.poll.",
    },
  },
  createOnce(context) {
    const reads: Array<LayoutRead> = [];
    const awaits: Array<ESTree.AwaitExpression> = [];
    const returned: Array<Node> = [];
    let inBrowserTest = false;

    function isMeasuring(step: Node): boolean {
      const argument = step.type === "AwaitExpression" ? step.argument : step;
      const isUnused = step.parent?.type === "ExpressionStatement";

      return (
        !isUnused &&
        !isInPage(step) &&
        !isRetried(step) &&
        !SETTLES.test(context.sourceCode.getText(argument)) &&
        nodeReaches(context, argument, MEASURES)
      );
    }

    function stepBefore(node: Node): ESTree.AwaitExpression | undefined {
      const around = functionAround(node);

      return awaits.findLast(
        (each) =>
          each.range[1] <= node.range[0] &&
          functionAround(each) === around &&
          !nodeReaches(context, each.argument, FONTS_READY) &&
          !isMeasuring(each),
      );
    }

    function isMoving(step: ESTree.AwaitExpression): boolean {
      const text = context.sourceCode.getText(step.argument);

      return (
        !SETTLES.test(text) && !ENDS_SETTLED.test(text) && nodeReaches(context, step.argument, ACTS)
      );
    }

    function checkTrip(trip: Node, trips: ReadonlyArray<Node>): void {
      const before = stepBefore(trip);

      if (before !== undefined && isMoving(before)) {
        context.report({ node: trip, messageId: "moving" });
      }

      const dependents = dependentsOf(context, trip);

      const isTogether =
        isCollected(trip) ||
        (trip.type === "AwaitExpression" && readsApart(context, trip.argument));

      const isSplit =
        (isTogether && comparesPositions(context, trip)) ||
        trips.some(
          (other) =>
            other.range[1] <= trip.range[0] &&
            functionAround(other) === functionAround(trip) &&
            stepsBetween(other, trip).every((step) => !nodeReaches(context, step, ACTS)) &&
            [...dependentsOf(context, other)].some((each) => dependents.has(each)),
        );

      if (isSplit) context.report({ node: trip, messageId: "split" });
    }

    function stepsBetween(from: Node, to: Node): ReadonlyArray<Node> {
      return awaits.filter(
        (each) => each.range[0] >= from.range[1] && each.range[1] <= to.range[0],
      );
    }

    return {
      before() {
        reads.length = 0;
        awaits.length = 0;
        returned.length = 0;
        inBrowserTest = false;
      },
      ImportDeclaration(node) {
        if (/^(?:@playwright\/test|playwright(?:-core)?)$/u.test(node.source.value)) {
          inBrowserTest = true;
        }
      },
      AwaitExpression(node) {
        awaits.push(node);
      },
      ReturnStatement({ argument }) {
        if (argument?.type === "CallExpression") returned.push(argument);
      },
      MemberExpression(node) {
        if (node.computed || node.property.type !== "Identifier" || isWritten(node)) return;

        const { name } = node.property;

        if (GEOMETRY.has(name) || IMAGE.has(name)) reads.push({ node, name });
      },
      ObjectPattern(node) {
        for (const property of node.properties) {
          if (
            property.type === "Property" &&
            property.key.type === "Identifier" &&
            IMAGE.has(property.key.name)
          ) {
            reads.push({ node: property, name: property.key.name });
          }
        }
      },
      "Program:exit"() {
        if (!inBrowserTest) return;

        for (const { node, name } of reads) {
          const isImage = IMAGE.has(name);
          const wanted = isImage ? DECODED : FONTS_READY;

          if (!isReady(context, node, { wanted, awaits })) {
            context.report({ node, messageId: isImage ? "image" : "fonts" });
          }
        }

        const measuring = [...awaits, ...returned].filter((step) => isMeasuring(step));
        const trips = measuring.filter(
          (step) => !measuring.some((inner) => inner !== step && isWithin(inner, step)),
        );

        for (const trip of trips.toSorted((left, right) => left.range[0] - right.range[0])) {
          checkTrip(trip, trips);
        }
      },
    };
  },
});
