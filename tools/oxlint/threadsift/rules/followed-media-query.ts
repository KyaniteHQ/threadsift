import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import {
  calledMember,
  calledName,
  functionAround,
  isFunction,
  memberName,
  nodesIn,
} from "../shared/tree-walk.ts";
import type { FunctionNode } from "../shared/tree-walk.ts";

type Node = ESTree.Node;

const RENDERS = /^(?:[A-Z]|use[A-Z])/u;
const RUNS_ONCE = new Set([
  "useState",
  "useRef",
  "useMemo",
  "useReducer",
  "useEffect",
  "useLayoutEffect",
]);
const WRITES = new Set(["toggle", "setAttribute", "toggleAttribute", "setProperty", "say"]);

function queryOf(context: Context, node: Node): ESTree.CallExpression | null {
  if (node.type === "CallExpression") {
    return (calledName(node) ?? calledMember(node)) === "matchMedia" ? node : null;
  }

  const made = node.type === "Identifier" ? definitionOf(context, node)?.node : undefined;

  return made?.type === "VariableDeclarator" && made.init !== null && made.init !== node
    ? queryOf(context, made.init)
    : null;
}

function mediaOf(context: Context, node: Node): string | null {
  const [media] = queryOf(context, node)?.arguments ?? [];

  return media === undefined ? null : context.sourceCode.getText(media);
}

function followedMedia(context: Context, node: Node): string | null {
  if (node.type === "AssignmentExpression" && node.left.type === "MemberExpression") {
    return memberName(node.left) === "onchange" ? mediaOf(context, node.left.object) : null;
  }

  return node.type === "CallExpression" &&
    node.callee.type === "MemberExpression" &&
    ["addEventListener", "addListener"].includes(calledMember(node) ?? "")
    ? mediaOf(context, node.callee.object)
    : null;
}

function nameOf(fn: FunctionNode): string {
  if (fn.id !== null && fn.id !== undefined) return fn.id.name;

  const { parent } = fn;

  return parent.type === "VariableDeclarator" && parent.id.type === "Identifier"
    ? parent.id.name
    : "";
}

function hookGiven(fn: FunctionNode): string | null {
  const { parent } = fn;

  return parent.type === "CallExpression" ? (calledName(parent) ?? calledMember(parent)) : null;
}

function writtenInto(node: Node): boolean {
  let child = node;

  for (let { parent } = node; parent !== null; { parent } = parent) {
    if (isFunction(parent)) return false;

    if (parent.type === "AssignmentExpression") {
      return parent.right === child && parent.left.type === "MemberExpression";
    }

    if (parent.type === "CallExpression") {
      return WRITES.has(calledMember(parent) ?? calledName(parent) ?? "");
    }

    child = parent;
  }

  return false;
}

function keptIn(read: Node): string | null {
  for (let { parent } = read; parent !== null && !isFunction(parent); { parent } = parent) {
    if (parent.type === "VariableDeclarator") {
      return parent.id.type === "Identifier" ? parent.id.name : null;
    }
  }

  return null;
}

function isReadOnce(read: Node): boolean {
  const fn = functionAround(read);
  const kept = keptIn(read);

  return (
    fn === null ||
    RENDERS.test(nameOf(fn)) ||
    RUNS_ONCE.has(hookGiven(fn) ?? "") ||
    writtenInto(read) ||
    (kept !== null &&
      nodesIn(fn).some(
        (node) => node.type === "Identifier" && node.name === kept && writtenInto(node),
      ))
  );
}

export const followedMediaQueryRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a media query that is read once, at the start, in a render or into the page, and never again when the system setting changes.",
    },
    messages: {
      once: "This keeps what the media query says now, and nothing reads it again when the setting changes. Read it again in the query's change event (useSyncExternalStore in the web app), read it at the moment of the press, or let CSS decide with @media.",
    },
  },
  createOnce(context) {
    return {
      Program(program) {
        const nodes = program.body.flatMap((statement) => nodesIn(statement));
        const followed = new Set(nodes.map((node) => followedMedia(context, node)));

        for (const node of nodes) {
          const media =
            node.type === "MemberExpression" && memberName(node) === "matches"
              ? mediaOf(context, node.object)
              : null;

          if (media !== null && !followed.has(media) && isReadOnce(node)) {
            context.report({ node, messageId: "once" });
          }
        }
      },
    };
  },
});
