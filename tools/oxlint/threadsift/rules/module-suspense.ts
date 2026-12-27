import { defineRule } from "@oxlint/plugins";
import type { Context } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import {
  functionOf,
  globalPathOf,
  isFunction,
  reached,
  spreadOut,
  variableOf,
  exits,
} from "../shared/react-code.ts";

const LOADS = /chunk|import|lazy|load|module|ready/iu;

function loadsCode(context: Context, resource: Node): boolean {
  const known = spreadOut(context, resource).flatMap((node) =>
    node.type === "CallExpression"
      ? reached(context, [functionOf(context, node.callee) ?? node])
      : [node],
  );

  if (known.some(({ type }) => type === "ImportExpression")) return true;

  const named = resource.type === "CallExpression" ? resource.callee : resource;
  const definition =
    named.type === "Identifier" ? variableOf(context, named)?.defs[0]?.type : undefined;

  return definition === "ImportBinding" && LOADS.test(globalPathOf(context, named));
}

function asksLoaded(context: Context, test: Node): boolean {
  return spreadOut(context, test).some((node) => {
    const variable = variableOf(context, node);
    const definition = variable?.defs[0];

    return (
      definition?.parent?.type === "VariableDeclaration" &&
      definition.parent.kind === "let" &&
      definition.parent.parent?.type === "Program" &&
      variable?.references.some(
        ({ identifier }) => identifier.parent?.type === "AssignmentExpression",
      ) === true
    );
  });
}

interface Place {
  readonly branch: boolean;
  readonly asked: boolean;
}

function placeOf(context: Context, node: Node): Place {
  let branch = false;

  for (let at = node; at.parent !== null && !isFunction(at); at = at.parent) {
    const { parent } = at;
    const test =
      parent.type === "LogicalExpression" && parent.right === at
        ? parent.left
        : (parent.type === "ConditionalExpression" || parent.type === "IfStatement") &&
            parent.test !== at
          ? parent.test
          : null;
    const earlier =
      parent.type === "BlockStatement"
        ? parent.body.slice(
            0,
            parent.body.findIndex(({ range }) => range[0] === at.range[0]),
          )
        : [];

    if (test !== null) branch = true;

    const asked =
      (test !== null && asksLoaded(context, test)) ||
      earlier.some(
        (each) =>
          each.type === "IfStatement" && exits(each.consequent) && asksLoaded(context, each.test),
      );

    if (asked) return { branch: true, asked: true };
  }

  return { branch, asked: false };
}

export const moduleSuspenseRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Refuse to suspend on code that may be loaded or may not be needed." },
    messages: {
      always:
        "This suspends on every render, also when nothing it loads is drawn. Call use only in the branch that needs the module, after asking whether the module has loaded already.",
      loaded:
        "use suspends for one render even when the module has loaded, and React then holds the screen back for 300 ms. Keep the loaded module in a variable of this file and write loaded ?? use(loading).",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const [resource] = node.arguments;

        if (
          !/^(?:React\.)?use$/u.test(globalPathOf(context, node.callee)) ||
          resource === undefined ||
          !loadsCode(context, resource)
        ) {
          return;
        }

        const { branch, asked } = placeOf(context, node);

        if (!asked) context.report({ node, messageId: branch ? "loaded" : "always" });
      },
    };
  },
});
