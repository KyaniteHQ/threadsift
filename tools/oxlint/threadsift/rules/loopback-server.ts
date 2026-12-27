import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

type Property = Extract<ESTree.Node, { type: "Property" }>;

const keyOf = ({ key }: Property): string | null => (key.type === "Identifier" ? key.name : null);

export const loopbackServerRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Require a server that a tool or a test starts to listen on this machine only.",
    },
    messages: {
      open: 'Without HOST the server listens on every network interface, so anyone on the network reaches this Instance. Add HOST: "127.0.0.1".',
    },
  },
  createOnce(context) {
    return {
      ObjectExpression(object) {
        const { parent } = object;

        if (parent.type !== "Property" || keyOf(parent) !== "env") return;

        const keys = new Set(
          object.properties.map((each) => (each.type === "Property" ? keyOf(each) : null)),
        );

        if (keys.has("PORT") && !keys.has("HOST")) {
          context.report({ node: object, messageId: "open" });
        }
      },
    };
  },
});
