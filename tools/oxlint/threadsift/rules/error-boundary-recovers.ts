import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { calleeName, nodesIn } from "../shared/react-code.ts";

type Member = ESTree.ClassBody["body"][number];

function nameOf(member: Member): string {
  return (member.type === "MethodDefinition" || member.type === "PropertyDefinition") &&
    member.key.type === "Identifier"
    ? member.key.name
    : "";
}

function setsState(context: Context, member: Member): boolean {
  return nodesIn(context, member).some((node) => calleeName(node) === "setState");
}

function isKeyed(context: Context, boundary: string): boolean {
  return nodesIn(context, context.sourceCode.ast).some(
    (node) =>
      node.type === "JSXOpeningElement" &&
      node.name.type === "JSXIdentifier" &&
      node.name.name === boundary &&
      node.attributes.some(
        (attribute) => attribute.type === "JSXAttribute" && attribute.name.name === "key",
      ),
  );
}

export const errorBoundaryRecoversRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Require an error boundary to leave its failed state." },
    messages: {
      stuck:
        "This boundary shows the failure until a reload, also after the screen under it changed. Clear the error in getDerivedStateFromProps when the address or subject it covers changes.",
    },
  },
  createOnce(context) {
    return {
      ClassBody(body) {
        const members = new Map(body.body.map((member) => [nameOf(member), member]));
        const caught = members.get("componentDidCatch");
        const fails =
          members.has("getDerivedStateFromError") ||
          (caught !== undefined && setsState(context, caught));
        const recovers =
          members.has("getDerivedStateFromProps") ||
          body.body.some((member) => member !== caught && setsState(context, member));
        const name = body.parent.type === "ClassDeclaration" ? (body.parent.id?.name ?? "") : "";

        if (fails && !recovers && !isKeyed(context, name)) {
          context.report({ node: body, messageId: "stuck" });
        }
      },
    };
  },
});
