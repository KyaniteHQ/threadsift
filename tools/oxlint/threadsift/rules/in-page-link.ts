import { defineRule } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import {
  attributesOf,
  calleeName,
  functionOf,
  literalOf,
  pathOf,
  plain,
  reached,
  valueOf,
} from "../shared/react-code.ts";

const ELSEWHERE = /^(?:#|[a-z][a-z\d+.-]*:|\/\/|\/api\/)/iu;

export const inPageLinkRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Refuse a plain link that would load the whole app again." },
    messages: {
      reloads:
        "A plain link inside the app loads the whole page again and drops its state. Use InternalLink (web/src/kit/InternalLink.tsx), or say that the link leaves the app with target or download.",
    },
  },
  createOnce(context) {
    const beginning = (href: Node): string => {
      const at = valueOf(context, href.type === "JSXExpressionContainer" ? href.expression : href);
      const literal = literalOf(context, at);

      if (typeof literal === "string") return literal;

      return at.type === "TemplateLiteral" ? (at.quasis[0]?.value.raw ?? "") : "";
    };

    const follows = (press: Node, isPath: boolean): boolean => {
      const handler = plain(press.type === "JSXExpressionContainer" ? press.expression : press);
      const known = functionOf(context, handler);

      if (known === null) {
        return !isPath || valueOf(context, handler) !== handler || handler.type !== "Identifier";
      }

      return reached(context, [known]).some(
        (each) =>
          calleeName(each) === "preventDefault" ||
          (each.type === "CallExpression" &&
            /[nN]avigate|open/u.test(pathOf(context, each.callee) ?? "")),
      );
    };

    return {
      JSXOpeningElement(element) {
        if (element.name.type !== "JSXIdentifier" || element.name.name !== "a") return;

        const { given, open } = attributesOf(context, element);
        const href = given.get("href");

        if (href === undefined || href === null || open) return;

        const start = beginning(href);
        const press = given.get("onClick");

        if (
          ELSEWHERE.test(start) ||
          given.has("target") ||
          given.has("download") ||
          (press !== undefined && press !== null && follows(press, start.startsWith("/")))
        ) {
          return;
        }

        context.report({ node: element, messageId: "reloads" });
      },
    };
  },
});
