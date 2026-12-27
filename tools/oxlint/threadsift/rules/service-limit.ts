import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";
import { z } from "zod";

import { repositoryPath } from "../shared/bindings.ts";
import { importedName, methodOf, sourceOf } from "../shared/const-source.ts";

const LIMIT = /^(?<service>[A-Z][A-Z0-9]*)_(?:[A-Z0-9]+_)*(?:BYTES|MAX|LIMIT|LIMITS|SIZE)$/u;

const COMPARED = new Set(["<", ">", "<=", ">="]);

const BOUNDS = new Set(["min", "max", "length", "maxLength", "take"]);

const OptionsSchema = z.tuple([z.object({ services: z.array(z.string()) })]);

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
      const source = sourceOf(context, node);

      if (source.type !== "Identifier") return;

      const limit = importedName(context, source);
      const service = LIMIT.exec(limit)?.groups?.["service"]?.toLowerCase();
      const [{ services }] = OptionsSchema.parse(context.options);

      if (service === undefined || !services.includes(service)) return;
      if (repositoryPath(context.filename).split(/[/.-]/u).includes(service)) return;

      context.report({ node, messageId: "shared", data: { limit, service } });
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
