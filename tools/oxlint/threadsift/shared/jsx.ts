import type { ESTree } from "@oxlint/plugins";

export type FunctionNode = ESTree.Function | ESTree.ArrowFunctionExpression;

export function isFunction(node: ESTree.Node): node is FunctionNode {
  return (
    node.type === "FunctionDeclaration" ||
    node.type === "FunctionExpression" ||
    node.type === "ArrowFunctionExpression"
  );
}

export function tagOf(element: ESTree.JSXElement): string | null {
  const { name } = element.openingElement;

  return name.type === "JSXIdentifier" ? name.name : null;
}

export function isIntrinsic(element: ESTree.JSXElement): boolean {
  return /^[a-z]/u.test(tagOf(element) ?? "");
}

export function attributeOf(
  element: ESTree.JSXElement,
  wanted: string,
): ESTree.JSXAttribute | null {
  for (const attribute of element.openingElement.attributes) {
    if (
      attribute.type === "JSXAttribute" &&
      attribute.name.type === "JSXIdentifier" &&
      attribute.name.name === wanted
    ) {
      return attribute;
    }
  }

  return null;
}

export function expressionOf(attribute: ESTree.JSXAttribute | null): ESTree.Expression | null {
  const value = attribute?.value ?? null;

  if (value === null) return null;

  if (value.type === "Literal") return value;

  return value.type === "JSXExpressionContainer" && value.expression.type !== "JSXEmptyExpression"
    ? value.expression
    : null;
}

export function branchesOf(expression: ESTree.Expression): Array<ESTree.Expression> {
  if (expression.type === "ConditionalExpression") {
    return [...branchesOf(expression.consequent), ...branchesOf(expression.alternate)];
  }

  return expression.type === "LogicalExpression"
    ? [...branchesOf(expression.left), ...branchesOf(expression.right)]
    : [expression];
}

export function leaves(statement: ESTree.Node): boolean {
  if (statement.type === "BlockStatement") return statement.body.some((each) => leaves(each));

  return statement.type === "ReturnStatement" || statement.type === "ThrowStatement";
}

export function isBlank(child: ESTree.JSXChild): boolean {
  if (child.type === "JSXText") return child.value.trim() === "";

  return child.type === "JSXExpressionContainer" && child.expression.type === "JSXEmptyExpression";
}
