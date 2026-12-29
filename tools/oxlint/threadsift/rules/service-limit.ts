import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";
import { z } from "zod";

import { definitionOf, repositoryPath } from "../shared/bindings.ts";
import { importedName, methodOf, nameOfKey, withoutTypes } from "../shared/const-source.ts";

const LIMIT = /(?:^|[_.])(?:BYTES|MAX|LIMITS?|SIZE|ENTRIES|LENGTH|CHARACTERS)(?:$|[_.])/u;

const ADAPTERS = /^src\/targets\//u;

const MAX_ALIAS_DEPTH = 4;

const COMPARED = new Set(["<", ">", "<=", ">="]);

const SHOWN_OR_CUT = new Set(["String", "slice"]);

const OptionsSchema = z.tuple([
  z.object({ services: z.array(z.string()), platforms: z.array(z.string()) }),
]);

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

function serviceIn(limit: string, judged: ReadonlySet<string>): string | undefined {
  return limit.split(/[_.]/u).find((word) => judged.has(word.toLowerCase()));
}

export const serviceLimitRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Apply the limit of one service only in the code of that service." },
    schema: [
      {
        type: "object",
        properties: {
          services: { type: "array", items: { type: "string" } },
          platforms: { type: "array", items: { type: "string" } },
        },
        required: ["services", "platforms"],
        additionalProperties: false,
      },
    ],
    messages: {
      shared:
        "{{limit}} is a limit of {{service}} alone, and this module also serves other targets, which then get a limit they do not have. Let the {{service}} adapter state its limit, and read it from there.",
    },
  },
  createOnce(context) {
    let path = "";
    let judged: ReadonlySet<string> = new Set();

    const judge = (node: ESTree.Node): void => {
      for (const limit of limitNames(context, node)) {
        const service = serviceIn(limit, judged);

        if (service === undefined || !LIMIT.test(limit)) continue;
        if (path.split(/[/.-]/u).includes(service.toLowerCase())) continue;

        context.report({ node, messageId: "shared", data: { limit, service } });

        return;
      }
    };

    return {
      before() {
        const [{ services, platforms }] = OptionsSchema.parse(context.options);

        path = repositoryPath(context.filename);
        judged = new Set(ADAPTERS.test(path) ? services : [...services, ...platforms]);
      },
      BinaryExpression(node) {
        if (!COMPARED.has(node.operator)) return;

        judge(node.left);
        judge(node.right);
      },
      CallExpression(node) {
        const called =
          node.callee.type === "Identifier" ? node.callee.name : (methodOf(node) ?? "");

        if (SHOWN_OR_CUT.has(called) || node.parent.type === "TemplateLiteral") return;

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
