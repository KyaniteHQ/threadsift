import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";
import { z } from "zod";

import { definitionOf, repositoryPath } from "../shared/bindings.ts";
import { importedName, methodOf, nameOfKey, withoutTypes } from "../shared/const-source.ts";

const LIMIT = /(?:^|[_.])(?:BYTES|MAX|LIMITS?|SIZE|ENTRIES|LENGTH|CHARACTERS)(?:$|[_.])/u;

const ADAPTERS = /^src\/targets\//u;

const MAX_ALIAS_DEPTH = 4;

const COMPARED = new Set(["<", ">", "<=", ">="]);

const BOUNDS = new Set(["min", "max", "length", "maxLength", "take", "limit"]);

const OptionsSchema = z.tuple([z.object({ services: z.array(z.string()) })]);

function limitNames(context: Context, node: ESTree.Node, depth = 0): ReadonlyArray<string> {
  const limit = withoutTypes(node);

  if (depth > MAX_ALIAS_DEPTH) return [];
  if (limit.type === "MemberExpression") {
    const member = nameOfKey(limit.property);

    return member === null
      ? []
      : limitNames(context, limit.object, depth).map((name) => `${name}.${member}`);
  }

  if (limit.type !== "Identifier") return [];

  const { node: declared } = definitionOf(context, limit) ?? {};

  return [
    importedName(context, limit),
    ...(declared?.type === "VariableDeclarator" && declared.init !== null
      ? limitNames(context, declared.init, depth + 1)
      : []),
  ];
}

export const serviceLimitRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Apply the limit of one service only in the code of that service." },
    schema: [
      {
        type: "object",
        properties: { services: { type: "array", items: { type: "string" } } },
        required: ["services"],
        additionalProperties: false,
      },
    ],
    messages: {
      shared:
        "{{limit}} is a limit of {{service}} alone, and this module also serves other targets, which then get a limit they do not have. Let the {{service}} adapter state its limit, and read it from there.",
    },
  },
  createOnce(context) {
    const judge = (node: ESTree.Node): void => {
      const path = repositoryPath(context.filename);
      const [{ services }] = OptionsSchema.parse(context.options);

      for (const limit of limitNames(context, node)) {
        const service = limit.split(/[_.]/u).find((word) => services.includes(word.toLowerCase()));

        if (service === undefined || !LIMIT.test(limit) || ADAPTERS.test(path)) continue;
        if (path.split(/[/.-]/u).includes(service.toLowerCase())) continue;

        context.report({ node, messageId: "shared", data: { limit, service } });

        return;
      }
    };

    return {
      BinaryExpression(node) {
        if (!COMPARED.has(node.operator)) return;

        judge(node.left);
        judge(node.right);
      },
      CallExpression(node) {
        if (!BOUNDS.has(methodOf(node) ?? "")) return;

        for (const argument of node.arguments) judge(argument);
      },
      Property(node) {
        if (node.parent.type === "ObjectExpression") judge(node.value);
      },
      AssignmentPattern(node) {
        judge(node.right);
      },
    };
  },
});
