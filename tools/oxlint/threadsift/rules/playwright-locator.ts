import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";
import { z } from "zod";

import { takesFirstOfList } from "../shared/first-match.ts";
import {
  calledName,
  initOf,
  methodOf,
  propertyOf,
  receiverOf,
  throughWrappers,
  unwrapped,
  variableOf,
} from "../shared/test-syntax.ts";

type Node = ESTree.Node;

const OptionsSchema = z.object({ listsOnly: z.boolean().default(false) });

const BY_TEXT = new Set([
  "getByText",
  "getByLabel",
  "getByPlaceholder",
  "getByTitle",
  "getByAltText",
]);

const NARROWS = new Set(["first", "last", "nth", "filter", "and", "all", "count", "evaluateAll"]);

const COUNTS = new Set(["toHaveCount"]);

const LOCATOR_ACTIONS = new Set([
  "click",
  "dblclick",
  "fill",
  "press",
  "check",
  "uncheck",
  "hover",
  "focus",
  "blur",
  "tap",
  "selectText",
  "selectOption",
  "setInputFiles",
  "scrollIntoViewIfNeeded",
  "boundingBox",
  "evaluate",
  "inputValue",
  "textContent",
  "innerText",
  "getAttribute",
]);

const VISIBLE = /:visible\b/u;

const ONLY_ONE = /^["'`](?:html|body|:root|(?:\w+)?#[\w-]+)["'`]$/u;

const PAGE_TYPE = /:\s*(?:Readonly<)?Page\b/u;

function isPage(context: Context, node: Node | null): boolean {
  if (node?.type === "MemberExpression") {
    return node.property.type === "Identifier" && node.property.name === "page";
  }

  if (node?.type !== "Identifier") return false;

  if (node.name === "page") return true;

  const init = initOf(context, node);

  if (init !== null) return methodOf(unwrapped(init)) === "newPage";

  const [definition] = variableOf(context, node)?.identifiers ?? [];

  return definition !== undefined && PAGE_TYPE.test(context.sourceCode.getText(definition));
}

function isPageWide(context: Context, node: Node | null): boolean {
  if (isPage(context, node)) return true;

  return (
    node?.type === "CallExpression" &&
    methodOf(node) === "locator" &&
    !isNarrowed(node) &&
    !VISIBLE.test(context.sourceCode.getText(node)) &&
    isPageWide(context, receiverOf(node))
  );
}

function isPattern(context: Context, value: Node): boolean {
  if (value.type === "Literal") return "regex" in value;

  if (value.type === "NewExpression") {
    return value.callee.type === "Identifier" && value.callee.name === "RegExp";
  }

  const init = initOf(context, value);

  return init !== null && isPattern(context, init);
}

function isExact(options: Node | undefined): boolean {
  const exact = propertyOf(options, "exact");

  return exact?.type === "Literal" && exact.value === true;
}

function matchesSubstring(context: Context, call: ESTree.CallExpression, name: string): boolean {
  const [first, options] = call.arguments;

  if (name === "getByRole") {
    const accessible = propertyOf(options, "name");

    return accessible !== null && !isPattern(context, accessible) && !isExact(options);
  }

  return first !== undefined && !isPattern(context, first) && !isExact(options);
}

function chainedMethod(node: Node): string | null {
  const { parent } = node;

  return parent?.type === "MemberExpression" && parent.object === node
    ? methodOf(parent.parent)
    : null;
}

function isNarrowed(node: Node): boolean {
  const outer = throughWrappers(node);
  const { parent } = outer;

  return (
    NARROWS.has(chainedMethod(outer) ?? "") ||
    methodOf(parent) === "and" ||
    parent?.type === "Property"
  );
}

function matcherOn(node: Node): string | null {
  const expected = node.parent;

  if (calledName(expected) !== "expect" || expected === null) return null;

  const { parent } = expected;

  if (parent?.type !== "MemberExpression" || parent.property.type !== "Identifier") return null;

  return parent.property.name === "not" ? chainedMethod(parent) : parent.property.name;
}

function isStrictUse(node: Node): boolean {
  const matcher = matcherOn(node);

  if (matcher !== null) return !COUNTS.has(matcher);

  return LOCATOR_ACTIONS.has(chainedMethod(node) ?? "");
}

function isUsedStrictly(context: Context, node: Node): boolean {
  if (isStrictUse(node)) return true;

  const { parent } = node;

  if (parent?.type !== "VariableDeclarator" || parent.id.type !== "Identifier") return false;

  return (
    variableOf(context, parent.id)?.references.some(({ identifier }) => isStrictUse(identifier)) ===
    true
  );
}

export const playwrightLocatorRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a Playwright locator that a second element can match: strict mode then fails the step, and only on some runs.",
    },
    messages: {
      substring:
        "On the whole page this matches every element whose text only contains these words, such as an Item title. Add exact: true or pass a RegExp.",
      announced:
        "The screen reader announcement repeats a shown text a moment later, so getByText can match two elements. Use shownText (smoke/screen-checks.ts), or narrow it with .first() or .filter().",
      hiddenCopy:
        "React keeps the hidden loading copy of an element beside the shown one, so this selector can match two elements. End it in :visible, or narrow it with .first() or .filter({ visible: true }).",
      firstOfList:
        "A selector list matches any of its parts, and this takes the one that comes first in the page, which can be a hidden one. End every part in :visible, or add .filter({ visible: true }) before .first().",
    },
    schema: [z.toJSONSchema(OptionsSchema, { target: "draft-4", io: "input" })],
  },
  createOnce(context) {
    let listsOnly = false;

    return {
      before() {
        ({ listsOnly } = OptionsSchema.parse(context.options[0] ?? {}));
      },
      CallExpression(node) {
        const name = methodOf(node);
        const receiver = receiverOf(node);

        if (name === null) return;

        if (takesFirstOfList(context, node)) context.report({ node, messageId: "firstOfList" });
        if (listsOnly) return;

        if (
          (name === "getByRole" || BY_TEXT.has(name)) &&
          isPage(context, receiver) &&
          matchesSubstring(context, node, name)
        ) {
          context.report({ node, messageId: "substring" });
        }

        if (name === "getByText" && !isNarrowed(node)) {
          context.report({ node, messageId: "announced" });
        }

        if (name !== "locator" || !isPageWide(context, receiver) || isNarrowed(node)) return;

        const [selector] = node.arguments;

        if (
          selector !== undefined &&
          !VISIBLE.test(context.sourceCode.getText(selector)) &&
          !ONLY_ONE.test(context.sourceCode.getText(selector)) &&
          isUsedStrictly(context, node)
        ) {
          context.report({ node, messageId: "hiddenCopy" });
        }
      },
    };
  },
});
