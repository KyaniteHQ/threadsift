import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { methodOf, nameOfKey, sourceOf, withoutTypes } from "../shared/const-source.ts";

const PAGE_ARGUMENTS = 3;

const CURSORS = new Set(["cursor", "truncated"]);

function isListCall(context: Context, node: ESTree.Node | null): boolean {
  if (node === null) return false;

  const read = withoutTypes(node);
  const call = read.type === "AwaitExpression" ? withoutTypes(read.argument) : read;

  if (call.type !== "CallExpression" || methodOf(call) !== "list") return false;

  const [first] = call.arguments;

  return (
    call.arguments.length === PAGE_ARGUMENTS ||
    (first !== undefined && sourceOf(context, first).type === "ObjectExpression")
  );
}

function takesCursor(context: Context, target: ESTree.Node | undefined): boolean {
  if (target?.type === "ObjectPattern") {
    return target.properties.some(
      (property) => property.type === "RestElement" || CURSORS.has(nameOfKey(property.key) ?? ""),
    );
  }

  if (target?.type !== "Identifier") return true;

  const scope = context.sourceCode.getScope(target);
  const variable = [scope, scope.upper, ...scope.childScopes]
    .flatMap((near) => near?.set.get(target.name) ?? [])
    .at(0);

  return (
    variable === undefined ||
    variable.references.some(({ identifier }) => passesCursor(context, identifier))
  );
}

function passesCursor(context: Context, page: ESTree.Node): boolean {
  const parent = page.parent ?? null;

  if (parent === null) return false;
  if (parent.type === "VariableDeclarator") {
    return parent.id !== page && takesCursor(context, parent.id);
  }
  if (parent.type === "AssignmentExpression" && parent.left === page) return false;
  if (parent.type !== "MemberExpression") return true;

  return CURSORS.has(nameOfKey(parent.property) ?? "");
}

export const pageCursorReadRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Refuse a page of a file listing whose cursor is never read." },
    messages: {
      dropped:
        "Read the cursor of this page. R2 may answer an empty page that still has a cursor, so an empty page is not the end of the list. Go on until cursor is null, or use a walk of src/core/stored-files/file-pages.ts.",
    },
  },
  createOnce(context) {
    return {
      VariableDeclarator(node) {
        if (isListCall(context, node.init) && !takesCursor(context, node.id)) {
          context.report({ node, messageId: "dropped" });
        }
      },
      AssignmentExpression(node) {
        if (isListCall(context, node.right) && !takesCursor(context, node.left)) {
          context.report({ node, messageId: "dropped" });
        }
      },
      MemberExpression(node) {
        const name = nameOfKey(node.property) ?? "";

        if (name === "then" && isListCall(context, node.object)) {
          const [next] = node.parent.type === "CallExpression" ? node.parent.arguments : [];

          if (next?.type === "ArrowFunctionExpression" && !takesCursor(context, next.params[0])) {
            context.report({ node, messageId: "dropped" });
          }
        } else if (
          withoutTypes(node.object).type === "AwaitExpression" &&
          isListCall(context, node.object) &&
          !CURSORS.has(name)
        ) {
          context.report({ node, messageId: "dropped" });
        }
      },
    };
  },
});
