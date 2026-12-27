import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";

const CHANGING_CALL =
  /^(?:set|add|delete|clear|push|pop|shift|unshift|splice|sort|reverse|fill|copyWithin|append|assign|defineProperty)$/u;

const HELD_BY_KEY = /^Weak(?:Map|Set)$/u;

const SETS_OWN_FIELD =
  /\bthis(?:\??\.#?\w+)+\s*(?:(?:[-+*/|&?]{1,2})?=(?!=)|\+\+|--|\.(?:set|add|delete|clear|push|pop|shift|splice)\()/u;

type Variable = ReturnType<Context["sourceCode"]["getScope"]>["variables"][number];

function isFunction(
  node: ESTree.Node | null,
): node is ESTree.Function | ESTree.ArrowFunctionExpression {
  return (
    node?.type === "FunctionDeclaration" ||
    node?.type === "FunctionExpression" ||
    node?.type === "ArrowFunctionExpression"
  );
}

function functionAround(start: ESTree.Node): ESTree.Node | null {
  let node: ESTree.Node | null = start.parent;

  while (node !== null && !isFunction(node)) node = node.parent;

  return node;
}

function changes(identifier: ESTree.Node): boolean {
  let held: ESTree.Node = identifier;
  let { parent } = held;

  while (
    parent !== null &&
    ((parent.type === "MemberExpression" && parent.object === held) ||
      parent.type === "TSNonNullExpression" ||
      parent.type === "TSAsExpression" ||
      parent.type === "ParenthesizedExpression" ||
      parent.type === "ChainExpression")
  ) {
    held = parent;
    ({ parent } = held);
  }

  if (parent === null) return false;

  if (parent.type === "AssignmentExpression") return parent.left === held && !isCursor(held);
  if (parent.type === "UpdateExpression") return true;
  if (parent.type === "UnaryExpression") return parent.operator === "delete";
  if (parent.type !== "CallExpression") return false;

  const { callee } = parent;
  const calls = callee === held || parent.arguments[0] === held ? callee : null;

  return (
    calls?.type === "MemberExpression" &&
    calls.property.type === "Identifier" &&
    CHANGING_CALL.test(calls.property.name) &&
    (callee === held ||
      (calls.object.type === "Identifier" && /^(?:Object|Reflect)$/u.test(calls.object.name)))
  );
}

function isCursor(target: ESTree.Node): boolean {
  return (
    target.type === "MemberExpression" &&
    target.property.type === "Identifier" &&
    target.property.name === "lastIndex"
  );
}

function namesIn(node: ESTree.Node, context: Context): ReadonlySet<string> {
  return new Set(context.sourceCode.getText(node).match(/[\p{ID_Start}$_][\p{ID_Continue}$]*/gu));
}

function valueOf(context: Context, node: ESTree.Node): ESTree.Node {
  const definition = node.type === "Identifier" ? definitionOf(context, node) : null;

  return definition?.node.type === "VariableDeclarator" ? (definition.node.init ?? node) : node;
}

function remembersPureResult(context: Context, { references }: Variable, at: ESTree.Node): boolean {
  const around = functionAround(at);

  if (!isFunction(around) || around.async || around.params.length === 0) return false;

  return references.some(({ identifier }) => {
    const { parent } = identifier;
    const call = parent?.type === "MemberExpression" ? parent.parent : null;

    if (
      functionAround(identifier) !== around ||
      call?.type !== "CallExpression" ||
      context.sourceCode.getText(call.callee) !== `${identifier.name}.set`
    ) {
      return false;
    }

    const [key] = call.arguments;
    const keyed = key === undefined ? new Set() : namesIn(valueOf(context, key), context);

    return around.params.every((param) => param.type === "Identifier" && keyed.has(param.name));
  });
}

function changesIn(context: Context, variable: Variable, home: ESTree.Node | null): boolean {
  return variable.references.some(
    (reference) =>
      !reference.init &&
      functionAround(reference.identifier) !== home &&
      changes(reference.identifier) &&
      !remembersPureResult(context, variable, reference.identifier),
  );
}

function isHeldByKey(init: ESTree.Node | null): boolean {
  return (
    init?.type === "NewExpression" &&
    init.callee.type === "Identifier" &&
    HELD_BY_KEY.test(init.callee.name)
  );
}

function calledFunction(context: Context, init: ESTree.Node | null): ESTree.Node | null {
  if (init?.type !== "CallExpression") return null;

  const callee =
    init.callee.type === "ParenthesizedExpression" ? init.callee.expression : init.callee;

  if (isFunction(callee)) return callee;

  const definition = callee.type === "Identifier" ? definitionOf(context, callee) : null;
  const declared =
    definition?.node.type === "VariableDeclarator" ? definition.node.init : definition?.node;

  return declared !== undefined && isFunction(declared) ? declared : null;
}

function keepsState(context: Context, called: ESTree.Node | null): boolean {
  if (!isFunction(called) || called.body === null) return false;

  const { variables } = context.sourceCode.getScope(called.body);

  return variables.some(
    (variable) => variable.defs[0]?.type === "Variable" && changesIn(context, variable, called),
  );
}

function isEmptyHolder(init: ESTree.Node | null): boolean {
  return (
    init?.type === "NewExpression" &&
    init.callee.type === "Identifier" &&
    /^(?:Map|Set)$/u.test(init.callee.name) &&
    init.arguments.length === 0
  );
}

function changesItself(context: Context, init: ESTree.Node | null): boolean {
  if (init?.type !== "NewExpression" || init.callee.type !== "Identifier") return false;

  const made = definitionOf(context, init.callee)?.node;

  if (made?.type !== "ClassDeclaration") return false;

  return made.body.body.some(
    (member) =>
      member.type === "MethodDefinition" &&
      member.kind !== "constructor" &&
      SETS_OWN_FIELD.test(context.sourceCode.getText(member)),
  );
}

export const noModuleStateRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a value of a module that changes: every request and every Instance in the process shares it, and it outlives the settings it was made from.",
    },
    messages: {
      shared:
        "This variable belongs to the module, so it lives as long as the process or the isolate and keeps a value made from settings that have changed since. Make the value where it is used, or hold it in an object that its owner creates and passes on.",
    },
  },
  createOnce(context) {
    return {
      Program(program) {
        const outer = context.sourceCode.getScope(program);
        const scopes = [outer, ...outer.childScopes.filter(({ type }) => type === "module")];

        const variableOf = (name: string) =>
          scopes.map(({ set }) => set.get(name)).find((variable) => variable !== undefined);

        const changing = (name: string) => {
          const variable = variableOf(name);

          return variable !== undefined && changesIn(context, variable, null);
        };

        const leavesEmpty = (name: string) =>
          variableOf(name)?.references.every(({ identifier }) => !changes(identifier)) === true;

        for (const statement of program.body) {
          const declaration =
            statement.type === "ExportNamedDeclaration" ? statement.declaration : statement;

          if (
            declaration?.type === "ClassDeclaration" &&
            declaration.id !== null &&
            changing(declaration.id.name)
          ) {
            context.report({ node: declaration.id, messageId: "shared" });
          }

          if (declaration?.type !== "VariableDeclaration") continue;

          const shared =
            declaration.kind === "let" ||
            declaration.kind === "var" ||
            declaration.declarations.some(
              ({ id, init }) =>
                (id.type === "Identifier" && !isHeldByKey(init) && changing(id.name)) ||
                (id.type === "Identifier" &&
                  statement.type === "ExportNamedDeclaration" &&
                  isEmptyHolder(init) &&
                  leavesEmpty(id.name)) ||
                changesItself(context, init) ||
                keepsState(context, calledFunction(context, init)),
            );

          if (shared) context.report({ node: declaration, messageId: "shared" });
        }
      },
    };
  },
});
