import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { calledAs, definitionOf } from "../shared/bindings.ts";
import { valueOf } from "../shared/browser-names.ts";
import {
  bodyNodes,
  calledName,
  contains,
  functionAround,
  isBefore,
  isFunction,
  memberName,
  nodesIn,
  ownNodes,
  textOf,
} from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";

const NEAREST = /block:\s*["']nearest["']/u;

const OFFSET = new Set(["getBoundingClientRect", "offsetTop"]);

const ORDER: ReadonlySet<string> = new Set(["<", "<=", ">", ">="]);

const SCROLLS = new Set(["scroll", "scrollBy", "scrollTo"]);

function sourceOf(context: Context, node: Node): Node | null {
  const holder = node.type === "Identifier" ? definitionOf(context, node)?.node : undefined;

  return holder?.type === "VariableDeclarator" && holder.init !== null && !contains(holder, node)
    ? holder.init
    : null;
}

function isMeasured(context: Context, value: Node): boolean {
  return [...nodesIn(value)].some((node) => {
    const source = sourceOf(context, node);

    return OFFSET.has(memberName(node) ?? "") || (source !== null && isMeasured(context, source));
  });
}

function onlyFits(call: Node, value: Node): boolean {
  if ([...nodesIn(value)].some((node) => memberName(node) === "clientHeight")) return true;

  for (let at = call.parent; at !== null && !isFunction(at); at = at.parent) {
    if (
      at.type === "IfStatement" &&
      ownNodes(at.test).some((node) => node.type === "BinaryExpression" && ORDER.has(node.operator))
    ) {
      return true;
    }
  }

  return false;
}

function jumps(context: Context, call: ESTree.CallExpression): boolean {
  const [options] = call.arguments;
  const name = calledName(call) ?? "";

  if (name === "scrollIntoView") {
    return options === undefined || !NEAREST.test(textOf(context, valueOf(context, options)));
  }

  return (
    SCROLLS.has(name) &&
    call.arguments.some((argument) => isMeasured(context, argument) && !onlyFits(call, argument))
  );
}

const ANNOUNCES = "announceNavigation";

function declares(statement: Node, name: string): boolean {
  const declared = statement.type === "ExportNamedDeclaration" ? statement.declaration : statement;

  return declared?.type === "FunctionDeclaration" && declared.id?.name === name;
}

function isAnnounced(context: Context, jump: Node): boolean {
  const owner = functionAround(jump);

  if (context.sourceCode.ast.body.some((statement) => declares(statement, ANNOUNCES))) return true;

  return (
    owner !== null &&
    bodyNodes(owner).some(
      (node) =>
        node.type === "CallExpression" &&
        calledAs(context, node) === ANNOUNCES &&
        isBefore(node, jump),
    )
  );
}

export const announcedJumpRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a jump to an element that the reading place does not hear of: a place restored late then scrolls the person back.",
    },
    messages: {
      silent:
        'The Reader can restore the saved place after this jump and undo it. Jump with scrollInto from web/src/reader/jump-to-comments.ts, or call announceNavigation(element) first. A scroll that only keeps an element in view passes block: "nearest".',
    },
    schema: [],
  },
  createOnce(context) {
    return {
      CallExpression(call) {
        if (jumps(context, call) && !isAnnounced(context, call)) {
          context.report({ node: call, messageId: "silent" });
        }
      },
      AssignmentExpression(assignment) {
        if (
          memberName(assignment.left) === "scrollTop" &&
          isMeasured(context, assignment.right) &&
          !onlyFits(assignment, assignment.right) &&
          !isAnnounced(context, assignment)
        ) {
          context.report({ node: assignment, messageId: "silent" });
        }
      },
    };
  },
});
