import { at, childrenOf, listAt, nameOf, nodesIn } from "./extension-modules.ts";
import type { Node } from "./extension-modules.ts";

const VALUE_WRAPPERS = new Set([
  "TSAsExpression",
  "TSInstantiationExpression",
  "TSNonNullExpression",
  "TSSatisfiesExpression",
  "TSTypeAssertion",
]);

const isType = ({ type }: Node): boolean => type.startsWith("TS") && !VALUE_WRAPPERS.has(type);

function valuesIn(node: Node): ReadonlyArray<Node> {
  const key = node.type === "MemberExpression" ? at(node, "property") : at(node, "key");
  const named = key?.type === "Identifier" && !("computed" in node && node.computed === true);
  const below = childrenOf(node).filter((child) => !isType(child) && !(named && child === key));

  return [node, ...below.flatMap((child) => valuesIn(child))];
}

function boundBy(pattern: Node | null): ReadonlyArray<string> {
  if (pattern === null) return [];

  switch (pattern.type) {
    case "Identifier":
      return [nameOf(pattern)];
    case "AssignmentPattern":
      return boundBy(at(pattern, "left"));
    case "RestElement":
      return boundBy(at(pattern, "argument"));
    case "Property":
      return boundBy(at(pattern, "value"));
    case "ArrayPattern":
      return listAt(pattern, "elements").flatMap((element) => boundBy(element));
    case "ObjectPattern":
      return listAt(pattern, "properties").flatMap((property) => boundBy(property));
    default:
      return [];
  }
}

function namesOf(declared: Node): ReadonlyArray<string> {
  return [
    ...boundBy(at(declared, "id")),
    ...["declarations", "specifiers"].flatMap((list) =>
      listAt(declared, list).flatMap((each) => boundBy(at(each, "id") ?? at(each, "local"))),
    ),
  ];
}

function namesOfModule(program: Node): ReadonlySet<string> {
  return new Set(
    listAt(program, "body").flatMap((statement) =>
      namesOf(at(statement, "declaration") ?? statement),
    ),
  );
}

function namesInside(fn: Node): ReadonlySet<string> {
  return new Set(
    nodesIn(fn).flatMap((node) =>
      namesOf(node).concat(
        listAt(node, "params").flatMap((param) => boundBy(param)),
        node.type === "CatchClause" ? boundBy(at(node, "param")) : [],
      ),
    ),
  );
}

export function lostNames(program: Node, fn: Node): ReadonlyArray<Node> {
  const ofModule = namesOfModule(program);
  const inside = namesInside(fn);

  return valuesIn(fn).filter((node) => ofModule.has(nameOf(node)) && !inside.has(nameOf(node)));
}
