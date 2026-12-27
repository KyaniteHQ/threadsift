import { defineRule } from "@oxlint/plugins";

const ROUTE = /\/api(?:\\?\/)\S/u;

export const noRoutePatternRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Refuse a hand-written pattern that names API routes." },
    messages: {
      copy: "This pattern is a second list of the routes and goes stale when a route is added, moved or removed. Ask the registered routes (app.routes, the access plan of the route) or build the pattern from the constant of the path.",
    },
  },
  createOnce(context) {
    return {
      Literal(node) {
        if ("regex" in node && ROUTE.test(node.regex.pattern)) {
          context.report({ node, messageId: "copy" });
        }
      },
    };
  },
});
