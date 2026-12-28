import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import {
  bindingOf,
  bodyOf,
  childCall,
  holderOf,
  importedCall,
  initOf,
  isKill,
  isPause,
  isSame,
  reaches,
  receiverNode,
  receiverOf,
  sourceOf,
  unwrapped,
} from "../shared/tool-calls.ts";
import {
  calledMethod,
  childrenOf,
  enclosing,
  FUNCTIONS,
  propertyOf,
  someWithin,
} from "../shared/tree.ts";

type Node = ESTree.Node;
type Call = ESTree.CallExpression;

const FOLDER_MAKERS: ReadonlySet<string> = new Set(["mkdtemp", "mkdtempSync"]);
const PLAIN_MAKERS: ReadonlySet<string> = new Set(["mkdir", "mkdirSync"]);
const SPAWNS: ReadonlySet<string | null> = new Set(["fork", "spawn"]);
const LISTENS: ReadonlySet<string | null> = new Set(["addListener", "on", "once"]);
const EVENTS: ReadonlySet<string> = new Set(["node:events"]);
const HANDLES_SIGNALS = /\bSIGINT\b/u;
const CALLS: ReadonlySet<string> = new Set(["CallExpression"]);
const EXPORTS: ReadonlySet<string> = new Set(["ExportNamedDeclaration"]);
const RELEASES =
  /^(?:close|destroy|dispose|end|kill|release|remove|rm|rmdir|stop|terminate|unlink)/iu;
const SAFE_CALLS =
  /^(?:Boolean|Number|String|add|addEventListener|addListener|basename|delete|dirname|entries|get|has|includes|join|map|max|min|now|on|once|parse|pipe|push|randomBytes|randomUUID|relative|resolve|set\w*|slice|toString|trim|unref|write)$/u;
const POLLS: ReadonlySet<string> = new Set(["DoWhileStatement", "WhileStatement"]);

function listensForSignals(context: Context): boolean {
  const { ast } = context.sourceCode;

  return (
    HANDLES_SIGNALS.test(context.sourceCode.text) &&
    someWithin(
      ast,
      (inner) =>
        inner.type === "CallExpression" &&
        LISTENS.has(calledMethod(inner)) &&
        receiverOf(inner) === "process",
    )
  );
}

function fromHandler(context: Context, call: Call): boolean {
  if (call.callee.type !== "Identifier") return false;

  const parent = definitionOf(context, call.callee)?.parent;

  if (parent?.type !== "ImportDeclaration" || !parent.source.value.startsWith(".")) return false;

  const module = resolve(dirname(context.filename), parent.source.value);

  return existsSync(module) && HANDLES_SIGNALS.test(readFileSync(module, "utf8"));
}

function givenToHolder(context: Context, start: Node): boolean {
  for (let call = enclosing(start, CALLS); call !== null; call = enclosing(call, CALLS)) {
    if (call.type !== "CallExpression") return false;
    if (fromHandler(context, call)) return true;

    if (calledMethod(call) === "own" && call.callee.type === "MemberExpression") {
      const { object } = call.callee;
      const made = object.type === "Identifier" ? initOf(context, object) : null;

      return made === null;
    }
  }

  return false;
}

function killedOnAbort(context: Context, start: Node): boolean {
  const scope = enclosing(start, FUNCTIONS);

  return (
    scope !== null &&
    someWithin(scope, (inner) => {
      if (inner.type !== "CallExpression" || calledMethod(inner) !== "addEventListener") {
        return false;
      }

      const [event, run] = inner.arguments;
      const body = run === undefined ? null : bodyOf(context, run);

      return (
        event?.type === "Literal" &&
        event.value === "abort" &&
        body !== null &&
        reaches(context, body, isKill)
      );
    })
  );
}

function makesFolder(context: Context, call: Call): boolean {
  const { callee } = call;
  const name = callee.type === "Identifier" ? callee.name : calledMethod(call);

  if (name === null) return false;
  if (FOLDER_MAKERS.has(name)) return true;

  const [path] = call.arguments;

  return (
    PLAIN_MAKERS.has(name) &&
    path !== undefined &&
    someWithin(
      sourceOf(context, path),
      (inner) =>
        inner.type === "CallExpression" &&
        inner.callee.type === "Identifier" &&
        inner.callee.name === "tmpdir",
    )
  );
}

function isReturned(call: Call): boolean {
  const holder = call.parent.type === "AwaitExpression" ? call.parent.parent : call.parent;

  return holder.type === "ReturnStatement" || holder.type === "ArrowFunctionExpression";
}

const handedOn = (call: Call): boolean => isReturned(call) && enclosing(call, EXPORTS) !== null;

function blocksSignals(call: Call): boolean {
  const scope = enclosing(call, FUNCTIONS);

  return scope !== null && "async" in scope && !scope.async && !isReturned(call);
}

function isDetached({ key, value }: Extract<Node, { type: "Property" }>): boolean {
  return (
    key.type === "Identifier" &&
    key.name === "detached" &&
    value.type === "Literal" &&
    value.value === true
  );
}

const listensForError = (call: Call): boolean => {
  const [event] = call.arguments;

  return LISTENS.has(calledMethod(call)) && event?.type === "Literal" && event.value === "error";
};

function hears(context: Context, child: string, scope: Node, depth = 2): boolean {
  return someWithin(scope, (inner) => {
    if (inner.type !== "CallExpression") return false;
    if (listensForError(inner)) return bindingOf(context, rootOf(inner)) === child;

    const at = inner.arguments.findIndex((passed) => bindingOf(context, passed) === child);

    if (at === -1) return false;
    if (importedCall(context, inner, EVENTS) === "once") return true;

    const body = bodyOf(context, inner.callee);
    const parameter = body !== null && "params" in body ? body.params[at] : undefined;
    const name = bindingOf(context, parameter);

    return depth > 0 && body !== null && name !== null && hears(context, name, body, depth - 1);
  });
}

function rootOf(call: Call): Node | null {
  const receiver = receiverNode(call);

  return receiver?.type === "CallExpression" && LISTENS.has(calledMethod(receiver))
    ? rootOf(receiver)
    : receiver;
}

function hearsError(context: Context, call: Call): boolean {
  const { ast } = context.sourceCode;
  const holder = bindingOf(context, holderOf(call));

  if (holder !== null) return hears(context, holder, ast);

  for (let node: Node | null = call.parent; node !== null; node = node.parent) {
    if (node.type === "CallExpression") {
      if (listensForError(node) || importedCall(context, node, EVENTS) === "once") return true;

      const at = node.arguments.findIndex((passed) => isSame(passed, call));
      const body = bodyOf(context, node.callee);
      const parameter = body !== null && "params" in body ? body.params[at] : undefined;
      const name = bindingOf(context, parameter);

      return body !== null && name !== null && hears(context, name, body);
    }
    if (node.type === "VariableDeclarator" || node.type === "Property") {
      const kept = "key" in node ? node.key : null;

      return (
        kept?.type === "Identifier" &&
        someWithin(
          ast,
          (inner) =>
            inner.type === "CallExpression" &&
            listensForError(inner) &&
            propertyOf(receiverNode(inner) ?? inner) === kept.name,
        )
      );
    }
    if (FUNCTIONS.has(node.type)) return isReturned(call) && callersHear(context, node);
  }

  return false;
}

function callersHear(context: Context, maker: Node): boolean {
  let made = 0;
  let heard = 0;

  someWithin(context.sourceCode.ast, (inner) => {
    const body = inner.type === "CallExpression" ? bodyOf(context, inner.callee) : null;

    if (inner.type === "CallExpression" && body !== null && isSame(body, maker)) {
      made += 1;
      heard += hearsError(context, inner) ? 1 : 0;
    }

    return false;
  });

  return made > 0 && made === heard;
}

function namesReleased(context: Context, scope: Node): ReadonlySet<string> {
  const names = new Set<string>();

  someWithin(scope, (inner) => {
    if (inner.type !== "CallExpression") return false;

    const called = inner.callee.type === "Identifier" ? inner.callee.name : calledMethod(inner);

    if (called === null || !RELEASES.test(called)) return false;

    for (const node of [receiverNode(inner), ...inner.arguments]) {
      const name = bindingOf(context, node);

      if (name !== null) names.add(name);
    }

    return false;
  });

  return names;
}

const canFail = (node: Node): boolean => {
  if (FUNCTIONS.has(node.type)) return false;
  if (node.type === "ThrowStatement") return true;
  if (node.type === "CallExpression") {
    const called = node.callee.type === "Identifier" ? node.callee.name : calledMethod(node);

    if (called === null || !SAFE_CALLS.test(called)) return true;
  }

  return childrenOf(node).some((child) => canFail(child));
};

function madeIn(
  context: Context,
  statement: Node,
  isMaker: (called: string | null) => boolean,
): ReadonlyArray<string> {
  if (statement.type !== "VariableDeclaration") return [];

  return statement.declarations.flatMap(({ id, init }) => {
    const made = init === null ? null : unwrapped(init);
    const name = bindingOf(context, id);

    if (name === null || made === null) return [];
    if (made.type === "NewExpression") return isMaker(null) ? [name] : [];
    if (made.type !== "CallExpression") return [];

    const called = made.callee.type === "Identifier" ? made.callee.name : calledMethod(made);

    return called !== "own" && isMaker(called) ? [name] : [];
  });
}

function leftBySetUp(context: Context, statements: ReadonlyArray<Node>): ReadonlyArray<Node> {
  return statements.flatMap((statement, at) => {
    const everything = madeIn(context, statement, () => true);

    if (everything.length === 0) return [];

    const folders = madeIn(context, statement, (called) => FOLDER_MAKERS.has(called ?? ""));
    const later = statements.slice(at + 1);
    const end = later.findIndex((next) => {
      const cleanup = next.type === "TryStatement" ? next.finalizer : null;
      const names = cleanup === null ? folders : everything;
      const scope = next.type === "ExpressionStatement" ? unwrapped(next.expression) : cleanup;

      return scope !== null && names.some((name) => namesReleased(context, scope).has(name));
    });

    return end > 0 && later.slice(0, end).some((between) => canFail(between)) ? [statement] : [];
  });
}

function killedBefore(context: Context, wait: ESTree.AwaitExpression): boolean {
  const statement = wait.parent;
  const block = statement.parent;

  if (statement.type !== "ExpressionStatement") return false;
  if (block?.type !== "BlockStatement" && block?.type !== "Program") return false;
  if (POLLS.has(block.parent?.type ?? "")) return false;

  return block.body
    .slice(0, block.body.indexOf(statement))
    .some((earlier) => reaches(context, earlier, isKill));
}

export const toolCleanupRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require a tool to clean up on Ctrl-C as well, and to await the end of a process that it stops.",
    },
    messages: {
      signal:
        "Ctrl-C and SIGTERM skip finally, so they leave this behind. Do the work in inScratch (tools/sample-instance/scratch.ts), or hand it to held.own, which release it on a signal too.",
      unheard:
        'A program that cannot start sends only an error event. With no listener the event ends the tool at once, before any cleanup. Await once(child, "spawn"), or listen for "error" on this child in the function that starts it.',
      setUp:
        "A failure between this line and the cleanup leaves this behind, because nothing releases it yet. Start the try on the next line and do the set-up inside it, or make it with inScratch (tools/sample-instance/scratch.ts).",
      settled:
        "A fixed pause does not prove that the process has ended, so the cleanup can run under it. Await its exit event, with SIGKILL from a timer.",
    },
  },
  createOnce(context) {
    const checkSetUp = ({ body }: ESTree.BlockStatement | ESTree.Program): void => {
      for (const made of leftBySetUp(context, body)) {
        context.report({ node: made, messageId: "setUp" });
      }
    };

    return {
      BlockStatement: checkSetUp,
      Program: checkSetUp,
      CallExpression(call) {
        if (
          makesFolder(context, call) &&
          !handedOn(call) &&
          !blocksSignals(call) &&
          !listensForSignals(context) &&
          !givenToHolder(context, call)
        ) {
          context.report({ node: call, messageId: "signal" });
        }

        if (SPAWNS.has(childCall(context, call)) && !hearsError(context, call)) {
          context.report({ node: call, messageId: "unheard" });
        }
      },
      Property(property) {
        const call = enclosing(property, CALLS);
        const givenAway = call?.type === "CallExpression" && handedOn(call);

        if (
          isDetached(property) &&
          !givenAway &&
          !listensForSignals(context) &&
          !killedOnAbort(context, property) &&
          !givenToHolder(context, property)
        ) {
          context.report({ node: property, messageId: "signal" });
        }
      },
      AwaitExpression(wait) {
        if (isPause(context, wait.argument) && killedBefore(context, wait)) {
          context.report({ node: wait, messageId: "settled" });
        }
      },
    };
  },
});
