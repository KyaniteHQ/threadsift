import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { nodeReaches } from "../shared/called-source.ts";
import {
  ancestorsOf,
  constantOf,
  isFunction,
  methodOf,
  propertyOf,
  receiverOf,
  resolved,
  siblingsOf,
  statementOf,
  unwrapped,
  valuesOf,
  variableOf,
} from "../shared/test-syntax.ts";

type Node = ESTree.Node;

const RETRIED = /\bawait\s+expect(?:\.\w+)?\((?!\s*await\b)/u;

const SIGNALS =
  /\bwaitFor(?!Timeout)\w*\(|\.promise\b|\.(?:finished|response)\(|\bawait\s+\w+\s*(?:;|$)/u;

const USES_SCREEN = /(?<!\bkeyboard|\bmouse)\.(?:click|fill|check|hover|press|tap|selectOption)\(/u;

const NOT_SHOWN = /\bwaitFor(?:Timeout|LoadState|URL)\(/u;

const ADDRESS = /\bexpect(?:\.\w+)?\(\s*\w+\s*\)\s*(?:\.not)?\s*\.(?:toHaveURL|toHaveTitle)\(/u;

const ABSENT = /\.not\.|\.(?:toBeHidden|toBeEmpty)\(|\.toHaveCount\(0\)/u;

const SHOWN = /^[^;]*?\)\.(?:toBeVisible\(|toHaveCount\([1-9])/u;

const UNSETTLED = /\.(?:goto|reload|goBack|goForward)\(|\bclock\s*\.install\(/u;

const WRITES = new Set(["post", "put", "patch", "delete"]);

const SAFE = /^(?:GET|HEAD|OPTIONS)$/iu;

const REQUEST = /(?:^|\.)\w*request$/iu;

const REQUEST_TYPE = /:\s*(?:Readonly<)?APIRequestContext\b/u;

const NAMES_ORIGIN = /["']?(?:content-type|origin)["']?\s*[:,}]/iu;

const ANSWERS = new Set(["fulfill", "continue", "fallback", "abort"]);

const RESOLVES = /(?<!\bPromise)\bresolve\(/u;

const ROUTE = /route|held/iu;

const ROUTE_TYPE = /\bRoute\b/u;

function isPlainDeclaration(context: Context, step: Node): boolean {
  return (
    step.type === "VariableDeclaration" && !/\bawait\b/u.test(context.sourceCode.getText(step))
  );
}

function stepAfter(context: Context, node: Node): Node | null {
  const { list, at } = siblingsOf(statementOf(node));

  return list.slice(at + 1).find((step) => !isPlainDeclaration(context, step)) ?? null;
}

function isStep(node: Node): boolean {
  const statement = statementOf(node);

  if (statement.type !== "ExpressionStatement") return false;

  const { expression } = statement;

  return (
    expression === node || (expression.type === "AwaitExpression" && expression.argument === node)
  );
}

function restoresViewport(context: Context, node: Node): boolean {
  return ancestorsOf(node).some((each) => {
    if (!isFunction(each)) return false;

    const text = context.sourceCode.getText(each);

    return /finally\s*\{[^}]*setViewportSize/u.test(text) || /\.newPage\(/u.test(text);
  });
}

function waits(context: Context, step: Node): boolean {
  const text = context.sourceCode.getText(step);

  return SIGNALS.test(text) || RETRIED.test(text);
}

function wasShown(context: Context, node: Node, step: Node): boolean {
  const { list, at } = siblingsOf(statementOf(node));
  const subject = /\bexpect(\([^;]*?\))\.(?:not|to\w+)\b/u.exec(
    context.sourceCode.getText(step),
  )?.[1];

  return (
    subject !== undefined &&
    list.slice(0, at).some((each) => {
      const [, ...claims] = context.sourceCode.getText(each).split(`expect${subject.slice(0, -1)}`);

      return claims.some((claim) => SHOWN.test(claim));
    })
  );
}

function seesAnswer(context: Context, node: Node, step: Node): boolean {
  const text = context.sourceCode.getText(step);

  if (SIGNALS.test(text)) return true;

  return RETRIED.test(text) && (!ABSENT.test(text) || wasShown(context, node, step));
}

function startsUnseen(context: Context, node: Node): boolean {
  const { list, at } = siblingsOf(statementOf(node));

  for (const step of list.slice(0, Math.max(at, 0)).toReversed()) {
    const text = context.sourceCode.getText(step);

    if (ADDRESS.test(text) || NOT_SHOWN.test(text)) continue;

    if (waits(context, step) || nodeReaches(context, step, USES_SCREEN)) return false;

    if (nodeReaches(context, step, UNSETTLED)) return !nodeReaches(context, step, RETRIED);
  }

  return false;
}

function goesOnAtOnce(context: Context, node: Node): boolean {
  const next = stepAfter(context, node);

  return (
    isStep(node) &&
    !ancestorsOf(node).some((each) => methodOf(each) === "route") &&
    next !== null &&
    /\bawait\b|\bexpect\(/u.test(context.sourceCode.getText(next)) &&
    !seesAnswer(context, node, next)
  );
}

function isRoute(context: Context, node: ESTree.CallExpression, receiver: Node): boolean {
  if (methodOf(node) === "fulfill" || ROUTE.test(context.sourceCode.getText(receiver))) return true;

  const [declared] = variableOf(context, unwrapped(receiver))?.identifiers ?? [];

  return declared !== undefined && ROUTE_TYPE.test(context.sourceCode.getText(declared));
}

function throughChain(node: Node): Node {
  return node.parent?.type === "ChainExpression" ? node.parent : node;
}

function isRelease(context: Context, callee: Node): boolean {
  if (callee.type !== "Identifier") return false;

  const declared = variableOf(context, callee)?.defs[0]?.node;

  if (
    declared?.type === "VariableDeclarator" &&
    declared.init !== null &&
    /\bwithResolvers\b/u.test(context.sourceCode.getText(declared.init))
  ) {
    return true;
  }

  return valuesOf(context, callee).some((value) => {
    if (isFunction(value)) return RESOLVES.test(context.sourceCode.getText(value));

    const maker = variableOf(context, value)?.defs[0];
    const promise = maker?.type === "Parameter" ? maker.node.parent : null;

    return (
      promise?.type === "NewExpression" && context.sourceCode.getText(promise.callee) === "Promise"
    );
  });
}

function isRequest(context: Context, receiver: Node): boolean {
  if (REQUEST.test(context.sourceCode.getText(receiver))) return true;

  const [declared] = variableOf(context, receiver)?.identifiers ?? [];

  return declared !== undefined && REQUEST_TYPE.test(context.sourceCode.getText(declared));
}

function optionsOf(context: Context, node: ESTree.CallExpression): Node | null {
  const [, options] = node.arguments;

  return options === undefined ? null : resolved(context, options);
}

function isWrite(context: Context, node: ESTree.CallExpression): boolean {
  if (methodOf(node) !== "fetch") return true;

  const method = propertyOf(optionsOf(context, node) ?? undefined, "method");
  const name = method === null ? "GET" : constantOf(context, method);

  return typeof name === "string" && !SAFE.test(name);
}

function carriesType(context: Context, node: ESTree.CallExpression): boolean {
  const options = optionsOf(context, node);

  if (options === null) return false;

  if (options.type !== "ObjectExpression") return true;

  const isOpen = options.properties.some((each) => each.type === "SpreadElement");
  const headers = propertyOf(options, "headers");

  return (
    isOpen ||
    ["data", "multipart"].some((name) => propertyOf(options, name) !== null) ||
    (headers !== null && nodeReaches(context, resolved(context, headers), NAMES_ORIGIN))
  );
}

type Message = "escape" | "pause" | "released" | "dropped" | "body" | "viewport";

type Check = (context: Context, node: ESTree.CallExpression, receiver: Node) => boolean;

const CHECKS: Readonly<Record<Message, readonly [ReadonlySet<string>, Check]>> = {
  escape: [
    new Set(["press"]),
    (context, node) => {
      const [key] = node.arguments;
      const next = stepAfter(context, node);

      return (
        key?.type === "Literal" &&
        key.value === "Escape" &&
        isStep(node) &&
        next !== null &&
        !waits(context, next)
      );
    },
  ],
  pause: [
    new Set(["pauseAt", "runFor", "fastForward"]),
    (context, node, receiver) =>
      /\bclock$/u.test(context.sourceCode.getText(receiver)) && startsUnseen(context, node),
  ],
  released: [
    new Set(["resolve"]),
    (context, node, receiver) =>
      (receiver.type === "Identifier"
        ? receiver.name !== "Promise"
        : receiver.type === "MemberExpression") && goesOnAtOnce(context, node),
  ],
  dropped: [
    ANSWERS,
    (context, node, receiver) => {
      const { parent } = throughChain(node);

      return (
        isRoute(context, node, receiver) &&
        (parent?.type === "ExpressionStatement" ||
          (parent?.type === "UnaryExpression" && parent.operator === "void"))
      );
    },
  ],
  body: [
    new Set([...WRITES, "fetch"]),
    (context, node, receiver) =>
      isRequest(context, receiver) && isWrite(context, node) && !carriesType(context, node),
  ],
  viewport: [new Set(["setViewportSize"]), (context, node) => !restoresViewport(context, node)],
};

export const playwrightStepOrderRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a browser test step that does not wait for the effect of the step before it, or that leaves the page changed for the next one.",
    },
    messages: {
      escape:
        "Escape closes something, and the next step starts before it has closed. Expect the closed state or the returned focus first.",
      pause:
        "The clock moves or stops before the page has started its timers. Expect something that the page shows first; its address is not enough.",
      released:
        "This lets a held answer go, and the next step does not wait until it has arrived, so a check that nothing changed can pass too early. Await a promise that resolves after the answer was delivered.",
      dropped:
        "Nothing waits until this answer has reached the page, so a check that follows can pass too early. Await it.",
      body: "A write without a body carries no content type, so the server refuses it as a possible cross-site form. Pass data, {} when there is nothing to send.",
      viewport:
        "Later steps inherit this size. Change it in a function that sets the size of before in a finally block.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        if (isRelease(context, node.callee) && goesOnAtOnce(context, node)) {
          context.report({ node, messageId: "released" });
        }

        const name = methodOf(node);
        const receiver = receiverOf(node);

        if (name === null || receiver === null) return;

        for (const [messageId, [methods, isWrong]] of Object.entries(CHECKS)) {
          if (methods.has(name) && isWrong(context, node, receiver)) {
            context.report({ node, messageId });
          }
        }
      },
    };
  },
});
