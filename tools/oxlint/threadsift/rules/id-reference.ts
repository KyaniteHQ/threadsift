import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import {
  attributeOf,
  branchesOf,
  expressionOf,
  isFunction,
  isIntrinsic,
  tagOf,
} from "../shared/jsx.ts";
import { holdsField, isLiveComponent, originOf } from "../shared/live-components.ts";
import { bare, constantOf, isReference, takenFrom, usesOf, valueOf } from "../shared/values.ts";

const REFERENCES = new Set([
  "aria-activedescendant",
  "aria-controls",
  "aria-describedby",
  "aria-details",
  "aria-errormessage",
  "aria-labelledby",
  "htmlFor",
]);
const DESCRIBING = /describ/iu;
const LIVE_ROLES = new Set(["alert", "status", "log"]);

interface Named {
  readonly key: string;
  readonly origin: ESTree.Node | null;
  readonly always: boolean;
}

interface Target {
  readonly named: Named;
  readonly element: ESTree.JSXElement;
}

interface Reference extends Target {
  readonly attribute: ESTree.JSXAttribute;
  readonly name: string;
}

function ownerOf(node: ESTree.Node): ESTree.Node | null {
  let owner: ESTree.Node | null = null;
  let at: ESTree.Node | null = node;

  while (at !== null) {
    if (isFunction(at)) owner = at;
    at = at.parent;
  }

  return owner;
}

function leaves(statement: ESTree.Node): boolean {
  if (statement.type === "BlockStatement") return statement.body.some((each) => leaves(each));

  return statement.type === "ReturnStatement" || statement.type === "ThrowStatement";
}

function conditionOf(test: string, holds: boolean): string {
  if (/^![\w.]+$/u.test(test)) return conditionOf(test.slice(1), !holds);

  return test.includes("!==") && !/&&|\|\|/u.test(test)
    ? conditionOf(test.replace("!==", "==="), !holds)
    : `${holds ? "if" : "unless"} ${test}`;
}

function conditionsOf(context: Context, node: ESTree.Node): Set<string> {
  const conditions = new Set<string>();
  const add = (test: ESTree.Node, holds: boolean): void => {
    conditions.add(conditionOf(context.sourceCode.getText(test), holds));
  };
  let child = node;
  let at = node.parent;

  while (at !== null) {
    if ((at.type === "ConditionalExpression" || at.type === "IfStatement") && at.test !== child) {
      add(at.test, at.consequent === child);
    } else if (at.type === "LogicalExpression" && at.right === child) {
      add(at.left, at.operator === "&&");
    } else if (at.type === "BlockStatement") {
      for (const statement of at.body) {
        if (
          statement.type === "IfStatement" &&
          statement.range[1] <= node.range[0] &&
          leaves(statement.consequent)
        ) {
          add(statement.test, false);
        }
      }
    }

    child = at;
    at = at.parent;
  }

  return conditions;
}

function mayBeAbsentFrom(context: Context, target: Target, element: ESTree.JSXElement): boolean {
  const held = conditionsOf(context, element);

  return [...conditionsOf(context, target.element)].some((condition) => !held.has(condition));
}

function saysLive(context: Context, element: ESTree.JSXElement): boolean {
  const role = expressionOf(attributeOf(element, "role"));
  const live = expressionOf(attributeOf(element, "aria-live"));

  return (
    tagOf(element) === "output" ||
    (live !== null && !(live.type === "Literal" && live.value === "off")) ||
    (role !== null &&
      branchesOf(role).some(
        (branch) => branch.type === "Literal" && LIVE_ROLES.has(String(branch.value)),
      )) ||
    isLiveComponent(context, element)
  );
}

function isUseId(context: Context, node: ESTree.Node | null): boolean {
  return (
    node?.type === "CallExpression" && /\buseId$/u.test(context.sourceCode.getText(node.callee))
  );
}

function namesIn(context: Context, node: ESTree.Node, always = true): Array<Named> {
  const value = valueOf(context, node);
  const at = isUseId(context, value) ? bare(node) : value;

  if (at.type === "Literal") {
    return String(at.value ?? "")
      .split(/\s+/u)
      .flatMap((key) => (key === "" ? [] : [{ key: `"${key}"`, origin: null, always }]));
  }

  if (at.type === "TemplateLiteral" && at.quasis.some((quasi) => /\s/u.test(quasi.value.raw))) {
    return at.expressions.flatMap((each) => namesIn(context, each, always));
  }

  if (at.type === "ConditionalExpression") {
    return [at.consequent, at.alternate].flatMap((each) => namesIn(context, each, false));
  }

  if (at.type === "LogicalExpression") {
    return [at.left, at.right].flatMap((each) => namesIn(context, each, false));
  }

  if (at.type === "CallExpression") {
    return at.arguments.flatMap((each) => namesIn(context, each, false));
  }

  if (at.type === "ArrayExpression") {
    return at.elements.flatMap((each) => (each === null ? [] : namesIn(context, each, false)));
  }

  const named = isReference(node) ? node : at;

  return [{ key: context.sourceCode.getText(named), origin: originOf(context, named), always }];
}

function isSame(one: Named, other: Named): boolean {
  return (
    one.key === other.key &&
    (one.origin === other.origin || one.origin === null || other.origin === null)
  );
}

function isOnlyReferred(context: Context, { origin, key }: Named): boolean {
  if (
    origin?.type !== "VariableDeclarator" ||
    origin.id.type !== "Identifier" ||
    origin.id.name !== key ||
    !isUseId(context, origin.init)
  ) {
    return false;
  }

  return usesOf(context, origin.id).every((use) => {
    let at = use.parent;

    while (at !== null && at.type !== "JSXAttribute" && !isFunction(at)) {
      if (at.type === "VariableDeclarator") return false;
      at = at.parent;
    }

    return (
      at?.type === "JSXAttribute" &&
      at.name.type === "JSXIdentifier" &&
      REFERENCES.has(at.name.name) &&
      isReference(use) &&
      constantOf(context, use) === origin
    );
  });
}

function givenTo(
  context: Context,
  { key, origin }: Named,
  components: ReadonlyArray<ESTree.JSXElement>,
): Array<Named> {
  if (origin === null || !isFunction(origin)) return [];

  const { parent } = origin;
  const component = parent?.type === "VariableDeclarator" ? parent.id : origin.id;

  if (component?.type !== "Identifier") return [];

  const [prop] = origin.params.flatMap((parameter) => takenFrom(parameter, key) ?? []);

  return prop === undefined
    ? []
    : components.flatMap((element) => {
        const given =
          tagOf(element) === component.name ? expressionOf(attributeOf(element, prop)) : null;

        return given === null ? [] : namesIn(context, given);
      });
}

export const idReferenceRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "An id reference names an element that is on the page, and an element that describes a control is not a live region too.",
    },
    messages: {
      absent:
        "The element with this id is rendered only in some states, so the reference points at nothing in the others. Set the reference under the same condition, as in {{attribute}}={open ? id : undefined}.",
      nowhere:
        "No element gets this id, so the reference points at nothing. Give the id to the element that {{attribute}} means.",
      twice:
        "This element describes a field through its id and is a live region too, so a refusal that moves the focus to the field is spoken twice. Take the live role off, or announce it only where no field is described by it.",
    },
  },
  createOnce(context) {
    let targets: Array<Target> = [];
    let references: Array<Reference> = [];
    let components: Array<ESTree.JSXElement> = [];

    return {
      before() {
        targets = [];
        references = [];
        components = [];
      },
      JSXElement(node) {
        if (!isIntrinsic(node)) components.push(node);

        for (const attribute of node.openingElement.attributes) {
          if (attribute.type !== "JSXAttribute") continue;

          const name = attribute.name.type === "JSXIdentifier" ? attribute.name.name : "";
          const expression = expressionOf(attribute);

          if (expression === null) continue;

          if (name === "id") {
            for (const named of namesIn(context, expression)) {
              targets.push({ named, element: node });
            }
          } else if (REFERENCES.has(name) || DESCRIBING.test(name)) {
            for (const named of namesIn(context, expression)) {
              references.push({ named, attribute, name, element: node });
            }
          }
        }
      },
      "Program:exit"() {
        for (const reference of references) {
          const { attribute, name, element, named } = reference;

          if (!REFERENCES.has(name)) continue;

          const near = targets.filter(
            (target) => isSame(target.named, named) && ownerOf(target.element) === ownerOf(element),
          );
          const isAbsent =
            named.always &&
            near.length > 0 &&
            near.every((target) => mayBeAbsentFrom(context, target, element));

          if (isAbsent) {
            context.report({ node: attribute, messageId: "absent", data: { attribute: name } });
          } else if (near.length === 0 && isOnlyReferred(context, named)) {
            context.report({ node: attribute, messageId: "nowhere", data: { attribute: name } });
          }
        }

        for (const target of targets) {
          const names = [target.named, ...givenTo(context, target.named, components)];
          const describes = references.some(
            ({ name, named, element }) =>
              DESCRIBING.test(name) &&
              names.some((each) => isSame(each, named)) &&
              holdsField(context, element),
          );

          if (describes && saysLive(context, target.element)) {
            context.report({ node: target.element.openingElement, messageId: "twice" });
          }
        }
      },
    };
  },
});
