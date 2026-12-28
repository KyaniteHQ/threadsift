import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree, Variable } from "@oxlint/plugins";

import { constantOf, propertyOf, variableAt } from "../shared/constants.ts";
import { isFunction } from "../shared/jsx.ts";
import type { FunctionNode } from "../shared/jsx.ts";
import { bare, functionNamed } from "../shared/values.ts";

const ADDS = new Set(["add", "push", "set", "unshift"]);
const DROPS = new Set(["delete", "pop", "shift", "splice"]);
const CUTS = new Set(["slice", "toSpliced"]);
const STORES = new Set(["localStorage", "sessionStorage"]);
const COPIES = new Set(["Array", "Object"]);

interface Place {
  readonly variable: Variable | null;
  readonly text: string;
}

interface Change {
  readonly node: ESTree.Node;
  readonly place: Place;
  readonly key: string;
}

interface Written {
  readonly node: ESTree.Node;
  readonly place: Place;
  readonly value: ESTree.Node;
}

interface Steps {
  readonly adds: Array<Change>;
  readonly drops: Array<Change>;
  readonly writes: Array<Written>;
  readonly calls: Array<ESTree.CallExpression>;
  readonly returns: Array<ESTree.ReturnStatement>;
  readonly saved: Array<ESTree.Node>;
}

const noSteps = (): Steps => ({
  adds: [],
  drops: [],
  writes: [],
  calls: [],
  returns: [],
  saved: [],
});

const isStringify = (node: ESTree.Node) =>
  node.type === "CallExpression" &&
  node.callee.type === "MemberExpression" &&
  node.callee.object.type === "Identifier" &&
  node.callee.object.name === "JSON" &&
  propertyOf(node.callee) === "stringify";

const isSpread = (node: ESTree.Node | null) => node?.type === "SpreadElement";

function addsEntry(node: ESTree.ArrayExpression | ESTree.ObjectExpression): boolean {
  return node.type === "ArrayExpression"
    ? node.elements.some((element) => isSpread(element)) && node.elements.length > 1
    : node.properties.some((property) => isSpread(property)) && hasNewKey(node);
}

const hasNewKey = (node: ESTree.Node) =>
  node.type === "ObjectExpression" &&
  node.properties.some((property) => property.type === "Property" && property.computed);

function isCut(given: ESTree.Node): boolean {
  const node = bare(given);

  if (node.type !== "CallExpression" || !CUTS.has(propertyOf(node.callee))) return false;

  const [first, second] = node.arguments;

  return (
    first !== undefined && !(second === undefined && first.type === "Literal" && first.value === 0)
  );
}

const objectOf = (node: ESTree.Node) => (node.type === "MemberExpression" ? node.object : null);

function functionAround(node: ESTree.Node): FunctionNode | null {
  const { parent } = node;

  if (parent === null) return null;

  return isFunction(parent) ? parent : functionAround(parent);
}

function placeOf(context: Context, given: ESTree.Node): Place {
  const node = bare(given);

  return {
    variable: node.type === "Identifier" ? variableAt(context, node, node.name) : null,
    text: context.sourceCode.getText(node),
  };
}

const isSame = (one: Place, other: Place) =>
  one.variable === null && other.variable === null
    ? one.text === other.text
    : one.variable === other.variable;

const isBefore = (one: ESTree.Node, other: ESTree.Node) => one.range[0] < other.range[0];

function growthsReaching(context: Context, steps: Steps): Set<ESTree.Node> {
  const found = new Set<ESTree.Node>();
  const seen = new Set<ESTree.Node>();

  const results = (body: FunctionNode): Array<ESTree.Node> =>
    body.body !== null && body.body.type !== "BlockStatement"
      ? [body.body]
      : steps.returns.flatMap((each) =>
          each.argument !== null && functionAround(each) === body ? [each.argument] : [],
        );

  const givenTo = (wanted: (call: ESTree.CallExpression) => boolean, index: number) =>
    steps.calls.flatMap((call) => {
      const given = wanted(call) ? call.arguments[index] : undefined;

      return given === undefined ? [] : [given];
    });

  const valuesOf = ({ defs, name }: Variable): Array<ESTree.Node> =>
    defs.flatMap(({ node }) => {
      if (node.type === "VariableDeclarator") {
        if (node.id.type !== "ArrayPattern") {
          return node.id.type === "Identifier" && node.init !== null ? [node.init] : [];
        }

        const [state, setter] = node.id.elements;

        return state?.type === "Identifier" && state.name === name && setter?.type === "Identifier"
          ? givenTo(
              ({ callee }) =>
                callee.type === "Identifier" &&
                callee.name === setter.name &&
                variableAt(context, callee, callee.name) ===
                  variableAt(context, setter, setter.name),
              0,
            )
          : [];
      }

      const index = isFunction(node)
        ? node.params.findIndex((each) => each.type === "Identifier" && each.name === name)
        : -1;

      return index === -1
        ? []
        : givenTo(({ callee }) => functionNamed(context, callee) === node, index);
    });

  const isDropped = (place: Place, before: ESTree.Node, around: FunctionNode | null) => {
    const keys = new Set(steps.adds.flatMap((add) => (isSame(add.place, place) ? [add.key] : [])));

    return steps.drops.some(
      (drop) =>
        isSame(drop.place, place) &&
        (drop.key === "" || !keys.has(drop.key)) &&
        functionAround(drop.node) === around &&
        (functionAround(before) !== around || isBefore(drop.node, before)),
    );
  };

  const followPlace = (node: ESTree.Node) => {
    const place = placeOf(context, node);
    const around = functionAround(node);
    const writes = steps.writes.filter((write) => isSame(write.place, place));
    const isCutBefore = writes.some(
      (write) =>
        isCut(write.value) && isBefore(write.node, node) && functionAround(write.node) === around,
    );

    if (isCutBefore || isDropped(place, node, around)) return;

    for (const add of steps.adds) {
      if (isSame(add.place, place) && !isDropped(place, node, functionAround(add.node))) {
        found.add(add.node);
      }
    }

    for (const write of writes) follow(write.value);
    for (const value of place.variable === null ? [] : valuesOf(place.variable)) follow(value);
  };

  const followCall = (node: ESTree.CallExpression) => {
    const { arguments: given, callee } = node;
    const name = propertyOf(callee);
    const object = objectOf(callee);

    if (isCut(node)) return;

    if (object === null) {
      const called = functionNamed(context, callee);

      if (called !== null) for (const each of results(called)) follow(each);

      return;
    }

    const isCopy = object.type === "Identifier" && COPIES.has(object.name);

    if (name === "concat" && given.length > 0) found.add(node);
    if (isCopy && name === "assign" && given.length > 1 && given.some((each) => hasNewKey(each))) {
      found.add(node);
    }

    for (const each of isCopy || isStringify(node) ? given : [object]) follow(each);
  };

  const follow = (given: ESTree.Node): void => {
    const node = bare(given);

    if (seen.has(node)) return;

    seen.add(node);

    if (node.type === "Identifier" || node.type === "MemberExpression") {
      followPlace(node);
    } else if (node.type === "CallExpression") {
      followCall(node);
    } else if (node.type === "ArrayExpression" || node.type === "ObjectExpression") {
      if (addsEntry(node)) found.add(node);

      const parts = node.type === "ArrayExpression" ? node.elements : node.properties;

      for (const part of parts) {
        if (part?.type === "SpreadElement") follow(part.argument);
        else if (part?.type === "Property") follow(part.value);
        else if (part !== null) follow(part);
      }
    } else if (node.type === "NewExpression") {
      for (const each of node.arguments) follow(each);
    } else if (node.type === "ConditionalExpression") {
      if (isCut(node.consequent) || isCut(node.alternate)) return;

      follow(node.consequent);
      follow(node.alternate);
    } else if (node.type === "LogicalExpression") {
      follow(node.left);
      follow(node.right);
    } else if (node.type === "SpreadElement" || node.type === "AwaitExpression") {
      follow(node.argument);
    } else if (isFunction(node)) {
      for (const each of results(node)) follow(each);
    }
  };

  for (const value of steps.saved) follow(value);

  return found;
}

function savedBy(context: Context, node: ESTree.CallExpression): Array<ESTree.Node> {
  const last = node.arguments.at(-1);

  if (propertyOf(node.callee) === "setItem") return last === undefined ? [] : [last];

  return node.callee.type === "Identifier" && node.arguments.length > 1
    ? node.arguments.filter((argument) => isStringify(constantOf(context, argument)))
    : [];
}

export const boundedStorageRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a stored collection that grows by an entry per write and never drops one.",
    },
    messages: {
      bound:
        "This adds an entry to what is saved to the browser's storage, and nothing drops an old one before the save, so it grows until the storage is full. Keep a list in the order of use and save it cut with .slice(-MAX).",
    },
  },
  createOnce(context) {
    let steps = noSteps();

    return {
      Program() {
        steps = noSteps();
      },
      ReturnStatement(node) {
        steps.returns.push(node);
      },
      UnaryExpression(node) {
        const { argument, operator } = node;

        if (operator === "delete" && argument.type === "MemberExpression") {
          steps.drops.push({
            node,
            place: placeOf(context, argument.object),
            key: context.sourceCode.getText(argument.property),
          });
        }
      },
      AssignmentExpression(node) {
        const { left, right } = node;

        steps.writes.push({ node, place: placeOf(context, left), value: right });

        if (left.type !== "MemberExpression") return;

        const place = placeOf(context, left.object);

        if (left.object.type === "Identifier" && STORES.has(left.object.name)) {
          steps.saved.push(right);
        } else if (propertyOf(left) === "length") {
          steps.drops.push({ node, place, key: "" });
        } else if (left.computed && left.property.type !== "Literal") {
          steps.adds.push({ node, place, key: context.sourceCode.getText(left.property) });
        }
      },
      CallExpression(node) {
        steps.calls.push(node);
        steps.saved.push(...savedBy(context, node));

        const object = objectOf(node.callee);
        const name = propertyOf(node.callee);
        const [first] = node.arguments;

        if (object === null || !(ADDS.has(name) || DROPS.has(name))) return;

        const hasKey = first !== undefined && ["add", "delete", "set"].includes(name);
        const change = {
          node,
          place: placeOf(context, object),
          key: hasKey ? context.sourceCode.getText(first) : "",
        };

        (ADDS.has(name) ? steps.adds : steps.drops).push(change);
      },
      "Program:exit"() {
        for (const node of growthsReaching(context, steps)) {
          context.report({ node, messageId: "bound" });
        }
      },
    };
  },
});
