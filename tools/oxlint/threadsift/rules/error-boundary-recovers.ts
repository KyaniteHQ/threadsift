import { defineRule } from "@oxlint/plugins";

export const errorBoundaryRecoversRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Require an error boundary to leave its failed state when its props change.",
    },
    messages: {
      stuck:
        "This boundary shows the failure until a reload, also after the screen under it changed. Clear the error in getDerivedStateFromProps when the address or subject it covers changes.",
    },
  },
  createOnce(context) {
    return {
      ClassBody(body) {
        const members = body.body.flatMap((member) =>
          (member.type === "MethodDefinition" || member.type === "PropertyDefinition") &&
          member.key.type === "Identifier"
            ? [member.key.name]
            : [],
        );
        const catches = members.some(
          (name) => name === "getDerivedStateFromError" || name === "componentDidCatch",
        );
        const recovers = members.some(
          (name) => name === "getDerivedStateFromProps" || name === "componentDidUpdate",
        );
        if (catches && !recovers) context.report({ node: body, messageId: "stuck" });
      },
    };
  },
});
