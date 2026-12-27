import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree, Scope, Variable } from "@oxlint/plugins";

type Range = readonly [start: number, end: number];

interface Placed {
  readonly around: ESTree.Node | null;
  readonly range: Range;
}

interface Late {
  readonly node: ESTree.AssignmentExpression;
  readonly around: ESTree.Node;
}

interface Found {
  readonly waits: Array<Placed>;
  readonly tests: Array<Placed>;
  readonly exits: Array<Range>;
  readonly fields: Array<Placed & { readonly name: string }>;
  readonly writes: Array<Late>;
}

const CONTINUATIONS: ReadonlySet<string> = new Set(["then", "catch", "finally"]);

function functionAround(node: ESTree.Node): ESTree.Node | null {
  const { parent } = node;

  if (parent === null) return null;

  return parent.type === "FunctionDeclaration" ||
    parent.type === "FunctionExpression" ||
    parent.type === "ArrowFunctionExpression"
    ? parent
    : functionAround(parent);
}

function fieldOf(node: ESTree.Node): string | null {
  if (node.type !== "MemberExpression" || node.object.type !== "ThisExpression" || node.computed) {
    return null;
  }

  return node.property.type === "PrivateIdentifier" ? `#${node.property.name}` : node.property.name;
}

function isReset(value: ESTree.Expression): boolean {
  return (
    (value.type === "Literal" && (value.value === null || value.value === false)) ||
    (value.type === "Identifier" && value.name === "undefined")
  );
}

function within([start, end]: Range, [from, to]: Range): boolean {
  return start >= from && end <= to;
}

function leaves(branch: ESTree.Statement): boolean {
  const last = branch.type === "BlockStatement" ? branch.body.at(-1) : branch;

  return last?.type === "ReturnStatement" || last?.type === "ThrowStatement";
}

function continues(around: ESTree.Node): boolean {
  const { parent } = around;

  return (
    parent?.type === "CallExpression" &&
    parent.callee.type === "MemberExpression" &&
    parent.callee.property.type === "Identifier" &&
    CONTINUATIONS.has(parent.callee.property.name)
  );
}

function waitBefore(found: Found, { node, around }: Late): number | null {
  const left = found.exits.filter((exit) => !within(node.range, exit));
  const ends = found.waits.flatMap(({ around: owner, range }) =>
    owner === around && range[1] <= node.range[1] && !left.some((exit) => within(range, exit))
      ? [range[1]]
      : [],
  );

  if (ends.length > 0) return Math.max(...ends);

  return continues(around) ? around.range[0] : null;
}

function outerVariables(context: Context, around: ESTree.Node): ReadonlyArray<Variable> {
  const variables: Array<Variable> = [];
  let scope: Scope | null = context.sourceCode.getScope(around);

  while (scope !== null) {
    if (!within(scope.block.range, around.range)) {
      variables.push(
        ...scope.variables.filter(({ defs }) =>
          defs.some(
            ({ parent }) => parent?.type === "VariableDeclaration" && parent.kind === "let",
          ),
        ),
      );
    }

    scope = scope.upper;
  }

  return variables;
}

function readsOf(variable: Variable): ReadonlyArray<Range> {
  return variable.references
    .filter((reference) => reference.isRead())
    .map(({ identifier }) => identifier.range);
}

function looksAgain(context: Context, found: Found, late: Late, from: number): boolean {
  const { node, around } = late;
  const { left } = node;
  const since: Range = [from, node.range[1]];
  const outer = outerVariables(context, around);
  const fields = found.fields.filter(({ range }) => range !== left.range);
  const name = fieldOf(left);
  const same =
    name === null
      ? outer
          .filter((variable) => left.type === "Identifier" && variable.name === left.name)
          .flatMap((variable) => readsOf(variable))
      : fields.filter((field) => field.name === name).map(({ range }) => range);

  if (same.some((range) => within(range, since))) return true;

  const shared = [
    ...fields.map(({ range }) => range),
    ...outer.flatMap((variable) => readsOf(variable)),
  ];

  return found.tests.some(
    ({ around: owner, range }) =>
      owner === around && within(range, since) && shared.some((read) => within(read, range)),
  );
}

function isShared(context: Context, { node, around }: Late): boolean {
  const { left } = node;

  if (fieldOf(left) !== null) return true;

  return (
    left.type === "Identifier" &&
    outerVariables(context, around).some((variable) => variable.name === left.name)
  );
}

export const lateStateWriteRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a field or an outer variable that is set after a wait by code that does not look at the shared state again.",
    },
    messages: {
      late: "Other code may have changed this state during the wait before this line, and the assignment overwrites that change. After the wait, look at the state again: return when it has moved on, or compute the new value from the current one.",
    },
  },
  createOnce(context) {
    const found: Found = { waits: [], tests: [], exits: [], fields: [], writes: [] };

    return {
      before() {
        found.waits.length = 0;
        found.tests.length = 0;
        found.exits.length = 0;
        found.fields.length = 0;
        found.writes.length = 0;
      },
      AwaitExpression(node) {
        found.waits.push({ around: functionAround(node), range: node.range });
      },
      IfStatement({ test, consequent }) {
        found.tests.push({ around: functionAround(test), range: test.range });

        if (leaves(consequent)) found.exits.push(consequent.range);
      },
      MemberExpression(node) {
        const name = fieldOf(node);

        if (name !== null) found.fields.push({ around: null, name, range: node.range });
      },
      AssignmentExpression(node) {
        const around = functionAround(node);

        if (around !== null && node.operator === "=" && !isReset(node.right)) {
          found.writes.push({ node, around });
        }
      },
      "Program:exit"() {
        for (const late of found.writes) {
          const from = waitBefore(found, late);

          if (from !== null && isShared(context, late) && !looksAgain(context, found, late, from)) {
            context.report({ node: late.node, messageId: "late" });
          }
        }
      },
    };
  },
});
