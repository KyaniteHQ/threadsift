import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import { expressionOf, tagOf } from "../shared/jsx.ts";
import { bare, isReference, valueOf } from "../shared/values.ts";

const BLOCKS = /^(?:aria-disabled|blocked|disabled)$/u;
const REASON = /descri|explain|hint|reason/iu;
const BUSY = /^(?!.*(?:exist|miss|noth|remain|sett|str)ing$)\w*(?:ing|busy|pending)$/iu;
const PERMISSION = /^(?:blocked|disabled|locked|can[A-Z]\w*|\w+able)$/u;

interface Fact {
  readonly text: string;
  readonly holds: boolean;
}

interface Reason {
  readonly always: boolean;
  readonly when: ReadonlyArray<Fact>;
}

type Given = readonly [name: string, value: ESTree.Node | null];

const NEVER: Reason = { always: false, when: [] };

function isNothing(node: ESTree.Node): boolean {
  return (
    (node.type === "Literal" && (node.value === null || node.value === false)) ||
    (node.type === "Identifier" && node.name === "undefined")
  );
}

function opposite({ text, holds }: Fact): Fact {
  return { text, holds: !holds };
}

function isSettledElsewhere(context: Context, node: ESTree.Node): boolean {
  const named = bare(node);

  if (!isReference(named)) return false;

  return (
    BUSY.test(named.name) ||
    (PERMISSION.test(named.name) && definitionOf(context, named)?.type === "Parameter")
  );
}

function factsOf(context: Context, node: ESTree.Node): Array<Fact> {
  if (isSettledElsewhere(context, node)) return [];

  const at = valueOf(context, node);
  const textIn = (part: ESTree.Node) => context.sourceCode.getText(part).replaceAll(/\s+/gu, " ");

  if (isNothing(at)) return [];

  if (at.type === "LogicalExpression" && at.operator !== "??") {
    return [...factsOf(context, at.left), ...factsOf(context, at.right)];
  }

  if (at.type === "ConditionalExpression" && isNothing(at.alternate)) {
    return factsOf(context, at.test);
  }

  if (at.type === "UnaryExpression" && at.operator === "!") {
    return factsOf(context, at.argument).map((fact) => opposite(fact));
  }

  if (at.type === "BinaryExpression" && /^[!=]==?$/u.test(at.operator)) {
    return [
      { text: `${textIn(at.left)} is ${textIn(at.right)}`, holds: at.operator.startsWith("=") },
    ];
  }

  return [{ text: textIn(at), holds: true }];
}

function causesOf(context: Context, node: ESTree.Node): Array<Array<Fact>> {
  const at = isSettledElsewhere(context, node) ? node : valueOf(context, node);

  if (at.type === "LogicalExpression" && at.operator === "||") {
    return [...causesOf(context, at.left), ...causesOf(context, at.right)];
  }

  if (at.type === "ConditionalExpression" && isNothing(at.alternate)) {
    return causesOf(context, at.test);
  }

  const facts = factsOf(context, at);

  return facts.length === 0 ? [] : [facts];
}

function givenWhenSet(context: Context, node: ESTree.Node): Array<Fact> {
  const text = context.sourceCode.getText(node);

  return ["null", "undefined"].map((nothing) => ({ text: `${text} is ${nothing}`, holds: false }));
}

function reasonOf(context: Context, node: ESTree.Node): Reason {
  const at = valueOf(context, node);
  const set = givenWhenSet(context, node);

  if (isNothing(at)) return NEVER;

  if (at.type === "ConditionalExpression") {
    const yes = reasonOf(context, at.consequent);
    const no = reasonOf(context, at.alternate);
    const facts = factsOf(context, at.test);
    const [only] = facts;

    return {
      always: yes.always && no.always,
      when: [
        ...set,
        ...yes.when,
        ...no.when,
        ...(yes.always ? facts : []),
        ...(no.always && only !== undefined && facts.length === 1 ? [opposite(only)] : []),
      ],
    };
  }

  if (at.type === "LogicalExpression") {
    const last = reasonOf(context, at.right);

    if (at.operator === "&&") return { always: false, when: factsOf(context, at.left) };

    return last.always
      ? last
      : { always: false, when: [...set, ...last.when, ...givenWhenSet(context, at.left)] };
  }

  return { always: true, when: [] };
}

function isBusy({ text }: Fact): boolean {
  const paths = text.replaceAll(/"[^"]*"/gu, "").match(/[A-Za-z_$][\w$.]*/gu) ?? [];
  const read = paths.filter((path) => !/^(?:is|null|undefined|true|false)$/u.test(path));

  return read.length > 0 && read.every((path) => path.split(".").some((part) => BUSY.test(part)));
}

function isUnexplained(context: Context, given: ReadonlyArray<Given>): boolean {
  const blocks = given.flatMap(([name, value]) => {
    if (!BLOCKS.test(name)) return [];

    return value === null ? [[{ text: "always", holds: true }]] : causesOf(context, value);
  });
  const reasons = given.flatMap(([name, value]) =>
    REASON.test(name) && value !== null ? [reasonOf(context, value)] : [],
  );

  return blocks.some(
    (facts) =>
      !facts.some((fact) => isBusy(fact)) &&
      !reasons.some(
        ({ always, when }) =>
          always ||
          when.some(({ text, holds }) =>
            facts.some((fact) => fact.text === text && fact.holds === holds),
          ),
      ),
  );
}

export const blockedSaysWhyRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A blocked button names the reason in every state that blocks it." },
    messages: {
      silent:
        "This button can be blocked in a state for which it carries no reason, so a press does nothing and a screen reader hears no cause. Give the reason in that state too: hint or reasonId on an action button, reason or describedBy on SwapButton, aria-describedby on a <button>.",
    },
  },
  createOnce(context) {
    return {
      ObjectExpression(node) {
        const given: Array<Given> = [];
        let isButton = false;
        let isOpen = false;

        for (const property of node.properties) {
          if (property.type === "SpreadElement") {
            const text = context.sourceCode.getText(property.argument);

            isButton ||= /label/iu.test(text);
            isOpen ||= REASON.test(text);
          } else if (property.key.type === "Identifier") {
            isButton ||= /label$/iu.test(property.key.name);
            given.push([property.key.name, property.value]);
          }
        }

        const block = node.properties.find(
          (property) =>
            property.type === "Property" &&
            property.key.type === "Identifier" &&
            BLOCKS.test(property.key.name),
        );

        if (isButton && !isOpen && block !== undefined && isUnexplained(context, given)) {
          context.report({ node: block, messageId: "silent" });
        }
      },
      JSXElement(node) {
        const { attributes } = node.openingElement;

        if (
          !/^button$|Button$/u.test(tagOf(node) ?? "") ||
          attributes.some(({ type }) => type === "JSXSpreadAttribute")
        ) {
          return;
        }

        const given = attributes.flatMap((attribute): Array<Given> =>
          attribute.type === "JSXAttribute" && attribute.name.type === "JSXIdentifier"
            ? [[attribute.name.name, expressionOf(attribute)]]
            : [],
        );

        if (isUnexplained(context, given)) {
          context.report({ node: node.openingElement, messageId: "silent" });
        }
      },
    };
  },
});
