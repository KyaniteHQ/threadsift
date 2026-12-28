import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import { usesOf, valueOf } from "../shared/values.ts";

const LISTINGS = new Set(["list", "listedKeys"]);
const PASSING = new Set(["map", "flatMap", "flat", "slice", "toSorted", "concat"]);
const EACH = new Set(["flatMap", "forEach", "map"]);
const MAX_STEPS = 12;

function nameOf(node: ESTree.Node): string | null {
  if (node.type === "Identifier") return node.name;

  return node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier"
    ? node.property.name
    : null;
}

function picksByKind(predicate: ESTree.Node | undefined): boolean {
  if (predicate?.type === "Identifier") return true;
  if (predicate?.type !== "ArrowFunctionExpression") return false;

  return !(predicate.body.type === "UnaryExpression" && predicate.body.operator === "!");
}

function pushedInto(context: Context, declared: ESTree.VariableDeclarator): Array<ESTree.Node> {
  if (declared.id.type !== "Identifier") return [];

  return usesOf(context, declared.id).flatMap((use) => {
    const { parent } = use;
    const call =
      parent?.type === "MemberExpression" && parent.object === use ? parent.parent : null;

    return parent !== undefined &&
      parent !== null &&
      nameOf(parent) === "push" &&
      call?.type === "CallExpression"
      ? call.arguments
      : [];
  });
}

function eachOf(fn: ESTree.Node): ESTree.Node | null {
  const call = fn.parent;

  return call?.type === "CallExpression" &&
    call.callee.type === "MemberExpression" &&
    EACH.has(nameOf(call.callee) ?? "")
    ? call.callee.object
    : null;
}

function sourcesOf(context: Context, node: ESTree.Node): ReadonlyArray<ESTree.Node | null> {
  if (node.type === "AwaitExpression") return [node.argument];
  if (node.type === "MemberExpression") return [node.object];
  if (node.type === "NewExpression") return node.arguments;
  if (node.type === "SpreadElement") return [node.argument];
  if (node.type !== "Identifier") return [];

  const declared = definitionOf(context, node)?.node;

  if (declared === undefined) return [];
  if (declared.type !== "VariableDeclarator") return [eachOf(declared)];

  const loop = declared.parent?.parent;

  return loop?.type === "ForOfStatement"
    ? [loop.right]
    : [declared.init, ...pushedInto(context, declared)];
}

function isWholeListing(context: Context, node: ESTree.Node | null, steps = 0): boolean {
  if (node === null || steps > MAX_STEPS) return false;

  const follow = (next: ESTree.Node | null) => isWholeListing(context, next, steps + 1);

  if (node.type === "ArrayExpression") return node.elements.some((element) => follow(element));
  if (node.type !== "CallExpression") {
    return sourcesOf(context, node).some((source) => follow(source));
  }

  const method = nameOf(node.callee) ?? "";

  if (LISTINGS.has(method)) return true;
  if (node.callee.type !== "MemberExpression") return false;
  if (method === "filter" && picksByKind(node.arguments[0])) return false;

  return (method === "filter" || PASSING.has(method)) && follow(node.callee.object);
}

export const listedFileDeletesRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse to delete stored files because a listing holds them: name the keys that a row held, or pick the keys of a kind that this code writes.",
    },
    messages: {
      listed:
        "These keys come from a listing, which can already hold a file that a Restore, a newer build or a later write put there. Delete the keys that the changed rows named, read in the same batch (src/core/stored-files/file-removal.ts), or first keep only the keys whose kind this code writes.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const { callee } = node;
        const [keys] = node.arguments;

        if (
          callee.type === "MemberExpression" &&
          nameOf(callee) === "delete" &&
          nameOf(valueOf(context, callee.object)) === "files" &&
          keys !== undefined &&
          isWholeListing(context, keys)
        ) {
          context.report({ node, messageId: "listed" });
        }
      },
    };
  },
});
