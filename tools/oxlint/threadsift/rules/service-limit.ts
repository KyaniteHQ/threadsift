import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";
import { z } from "zod";

import { repositoryPath } from "../shared/bindings.ts";

const LIMIT = /^(?<service>[A-Z][A-Z0-9]*)_(?:[A-Z0-9]+_)*(?:BYTES|MAX|LIMIT|LIMITS|SIZE)$/u;

const COMPARED = new Set(["<", ">", "<=", ">="]);

const OptionsSchema = z.tuple([z.object({ services: z.array(z.string()) })]);

export const serviceLimitRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Compare with the limit of one service only in the code of that service.",
    },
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
    return {
      BinaryExpression(node) {
        if (!COMPARED.has(node.operator)) return;

        const [{ services }] = OptionsSchema.parse(context.options);

        for (const side of [node.left, node.right] as const satisfies ReadonlyArray<ESTree.Node>) {
          if (side.type !== "Identifier") continue;

          const service = LIMIT.exec(side.name)?.groups?.["service"]?.toLowerCase();
          const path = repositoryPath(context.filename);

          if (service === undefined || !services.includes(service)) continue;
          if (path.split(/[/.-]/u).includes(service)) continue;

          context.report({ node: side, messageId: "shared", data: { limit: side.name, service } });
        }
      },
    };
  },
});
