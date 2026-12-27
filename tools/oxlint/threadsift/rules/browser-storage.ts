import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";
import { z } from "zod";

import { repositoryPath } from "../shared/bindings.ts";
import type { Node } from "../shared/react-code.ts";
import { calleeName, globalPathOf, names, nodesIn } from "../shared/react-code.ts";

const REMOVES = /^(?:remove|unstore|forget|clear)/u;

function isWrite(node: Node): node is ESTree.CallExpression {
  return (
    node.type === "CallExpression" &&
    calleeName(node) === "setItem" &&
    node.callee.type === "MemberExpression" &&
    node.arguments.length === 2
  );
}

function keepsByName(context: Context, left: Node): left is ESTree.MemberExpression {
  return (
    left.type === "MemberExpression" &&
    /^(?:local|session)Storage$/u.test(globalPathOf(context, left.object))
  );
}

function statementsAfter(node: Node): ReadonlyArray<Node> {
  for (let at: Node = node; at.parent !== null; at = at.parent) {
    if (at.parent.type === "BlockStatement") {
      const place = at.range[1];

      return at.parent.body.filter((each) => each.range[0] >= place);
    }
  }

  return [];
}

export const browserStorageRule = defineRule({
  meta: {
    type: "problem",
    schema: [{ type: "array", items: { type: "string" } }],
    docs: {
      description:
        "Send every browser storage write through a door that says whose data it is, so sign-out and a new library forget it.",
    },
    messages: {
      unscoped:
        "This entry names no library, so a new library at the same address, or the next person, reads it. Write what belongs to the library with storeInLibrary (web/src/data/entered-library.ts) and what belongs to the browser with storeForBrowser (web/src/base/storage-change.ts).",
      door: "Write what belongs to the library with storeInLibrary (web/src/data/entered-library.ts), which checks that the library is still open, and what belongs to the browser with storeForBrowser (web/src/base/storage-change.ts).",
      removeFirst:
        "A full storage makes this write throw, and the removal after it never runs. Remove first, or give the write its own changeStorage.",
      staleDoor:
        "oxlint.config.ts lists this module as a door to browser storage, and it writes none.",
    },
  },
  createOnce(context) {
    const found = { writes: false, door: false };

    return {
      before() {
        const doors = z.array(z.string()).parse(context.options[0] ?? []);

        found.writes = false;
        found.door = doors.includes(repositoryPath(context.filename));
      },
      AssignmentExpression(node) {
        if (keepsByName(context, node.left)) {
          context.report({
            node,
            messageId: names(context, node, "database") ? "door" : "unscoped",
          });
        }
      },
      CallExpression(node) {
        if (!isWrite(node)) return;

        found.writes = true;

        if (!found.door) {
          const scoped = node.arguments.some((argument) => names(context, argument, "database"));

          context.report({ node, messageId: scoped ? "door" : "unscoped" });
        }

        const removesLater = statementsAfter(node).some((each) =>
          nodesIn(context, each).some((inner) => REMOVES.test(calleeName(inner) ?? "")),
        );

        if (removesLater) context.report({ node, messageId: "removeFirst" });
      },
      "Program:exit"(node) {
        if (found.door && !found.writes) context.report({ node, messageId: "staleDoor" });
      },
    };
  },
});
