import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import {
  calleeName,
  exits,
  globalPathOf,
  literalOf,
  pathOf,
  plain,
  variableOf,
} from "../shared/react-code.ts";

const EQUALITIES = new Set(["===", "!==", "==", "!="]);
const ROUNDS = new Set(["ceil", "floor", "round", "trunc"]);

function measured(node: Node): Node {
  const at = plain(node);

  return at.type === "CallExpression" && ROUNDS.has(calleeName(at) ?? "") && at.arguments[0]
    ? measured(at.arguments[0])
    : at;
}

function scrollOf(context: Context, side: Node): string | null {
  if (side.type === "BinaryExpression" && (side.operator === "+" || side.operator === "-")) {
    return scrollOf(context, side.left) ?? scrollOf(context, side.right);
  }

  const path = globalPathOf(context, side);

  return /(?:^|\.)(?:scroll(?:Top|Left|X|Y)|page[XY]Offset)$/u.test(path) ? path : null;
}

function followsReads(
  context: Context,
  node: ESTree.BinaryExpression,
  side: Node,
  path: string,
): boolean {
  if (pathOf(context, side) === path) return true;

  const variable = variableOf(context, side);
  const given = variable?.defs[0]?.node;
  const written = (variable?.references ?? []).flatMap(({ identifier }) =>
    identifier.parent?.type === "AssignmentExpression" && identifier.parent.left === identifier
      ? [identifier.parent.right]
      : [],
  );
  const values = given?.type === "VariableDeclarator" && given.init ? [given.init, ...written] : [];
  const { parent } = node;
  const stops = parent?.type === "IfStatement" && parent.test === node && exits(parent.consequent);
  const settles = written.length === 0 || stops === node.operator.startsWith("=");

  if (!settles) return false;

  return values.length > 0 && values.every((each) => globalPathOf(context, each) === path);
}

export const noExactScrollRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Refuse to conclude from an equal scroll position that nothing moved." },
    messages: {
      exact:
        "The browser clamps and rounds a scroll position, so it rarely equals the number held from before. Compare within a tolerance, after clamping the held number to the range that can scroll.",
    },
  },
  createOnce(context) {
    return {
      BinaryExpression(node) {
        if (!EQUALITIES.has(node.operator)) return;

        const sides = [measured(node.left), measured(node.right)];
        const exact = sides.some((side, at) => {
          const path = scrollOf(context, side);
          const other = sides[1 - at];

          return (
            path !== null &&
            other !== undefined &&
            literalOf(context, other) !== 0 &&
            !followsReads(context, node, other, path)
          );
        });

        if (exact) context.report({ node, messageId: "exact" });
      },
    };
  },
});
