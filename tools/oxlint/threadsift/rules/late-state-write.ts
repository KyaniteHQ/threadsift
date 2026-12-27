import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree, Scope, Variable } from "@oxlint/plugins";

type Range = readonly [start: number, end: number];

interface Placed {
  readonly around: ESTree.Node | null;
  readonly range: Range;
}

interface Place {
  readonly root: ESTree.Node;
  readonly path: string;
}

interface Late extends Place {
  readonly node: ESTree.AssignmentExpression;
  readonly target: ESTree.Node;
  readonly around: ESTree.Node;
}

interface Found {
  readonly waits: Array<Placed>;
  readonly tests: Array<Placed & { readonly holds: Range | null }>;
  readonly values: Array<Range>;
  readonly exits: Array<Range>;
  readonly fields: Array<{ readonly path: string; readonly range: Range }>;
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

function placeOf(node: ESTree.Node): Place | null {
  if (node.type === "ThisExpression") return { root: node, path: "this" };

  if (node.type === "Identifier") return { root: node, path: node.name };

  if (node.type !== "MemberExpression" || node.computed) return null;

  const owner = placeOf(node.object);
  const name =
    node.property.type === "PrivateIdentifier" ? `#${node.property.name}` : node.property.name;

  return owner === null ? null : { root: owner.root, path: `${owner.path}.${name}` };
}

function targetsOf(left: ESTree.Node): ReadonlyArray<ESTree.Node> {
  if (left.type === "ArrayPattern") {
    return left.elements.flatMap((element) => (element === null ? [] : targetsOf(element)));
  }

  if (left.type === "ObjectPattern") {
    return left.properties.flatMap((property) =>
      targetsOf(property.type === "Property" ? property.value : property.argument),
    );
  }

  return left.type === "AssignmentPattern" ? targetsOf(left.left) : [left];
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

function waitsWithin(found: Found, value: Range): boolean {
  return found.waits.some(({ range }) => within(range, value));
}

function outerVariables(context: Context, around: ESTree.Node): ReadonlyArray<Variable> {
  const variables: Array<Variable> = [];
  let scope: Scope | null = context.sourceCode.getScope(around);

  while (scope !== null) {
    if (!within(scope.block.range, around.range)) {
      variables.push(
        ...scope.variables.filter(({ defs }) =>
          defs.some(({ parent }) => parent?.type === "VariableDeclaration"),
        ),
      );
    }

    scope = scope.upper;
  }

  return variables;
}

function isChangeable({ defs }: Variable): boolean {
  return defs.some(
    ({ parent }) => parent?.type === "VariableDeclaration" && parent.kind !== "const",
  );
}

function readsOf(variable: Variable): ReadonlyArray<Range> {
  return variable.references
    .filter((reference) => reference.isRead())
    .map(({ identifier }) => identifier.range);
}

function looksAgain(context: Context, found: Found, late: Late, from: number): boolean {
  const { node, around, path, target } = late;
  const since: Range = [from, node.range[1]];
  const outer = outerVariables(context, around).filter((variable) => isChangeable(variable));
  const fields = found.fields.filter(({ range }) => range !== target.range);
  const same = [
    ...fields.filter((field) => field.path === path).map(({ range }) => range),
    ...outer.filter(({ name }) => name === path).flatMap((variable) => readsOf(variable)),
  ];
  const used = [node.right.range, ...found.values].filter((range) => within(range, since));

  if (used.some((value) => same.some((range) => within(range, value) && range[0] >= from))) {
    return true;
  }

  const shared = [
    ...fields.map(({ range }) => range),
    ...outer.flatMap((variable) => readsOf(variable)),
  ];

  return found.tests.some(
    ({ around: owner, range, holds }) =>
      owner === around &&
      within(range, since) &&
      (holds === null || within(node.range, holds)) &&
      shared.some((read) => within(read, range)),
  );
}

function isShared(context: Context, { root, around, target }: Late): boolean {
  if (root.type === "ThisExpression") return target.type === "MemberExpression";

  return (
    root.type === "Identifier" &&
    outerVariables(context, around).some(
      (variable) => variable.name === root.name && (target !== root || isChangeable(variable)),
    )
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
    const found: Found = { waits: [], tests: [], values: [], exits: [], fields: [], writes: [] };

    return {
      before() {
        found.waits.length = 0;
        found.tests.length = 0;
        found.values.length = 0;
        found.exits.length = 0;
        found.fields.length = 0;
        found.writes.length = 0;
      },
      AwaitExpression(node) {
        found.waits.push({ around: functionAround(node), range: node.range });
      },
      ForOfStatement(node) {
        if (node.await) {
          found.waits.push({ around: functionAround(node), range: node.right.range });
        }
      },
      IfStatement({ test, consequent, range }) {
        const out = leaves(consequent);

        found.tests.push({
          around: functionAround(test),
          range: test.range,
          holds: out ? null : range,
        });

        if (out) found.exits.push(consequent.range);
      },
      VariableDeclarator({ init }) {
        if (init !== null) found.values.push(init.range);
      },
      MemberExpression(node) {
        const place = placeOf(node);

        if (place?.root.type === "ThisExpression") {
          found.fields.push({ path: place.path, range: node.range });
        }
      },
      AssignmentExpression(node) {
        const around = functionAround(node);

        if (around === null || isReset(node.right)) return;

        for (const target of targetsOf(node.left)) {
          const place = placeOf(target);

          if (place !== null) found.writes.push({ node, target, around, ...place });
        }
      },
      "Program:exit"() {
        for (const late of found.writes) {
          const from = waitBefore(found, late);
          const { node } = late;

          if (node.operator !== "=" && !waitsWithin(found, node.right.range)) continue;

          if (from !== null && isShared(context, late) && !looksAgain(context, found, late, from)) {
            context.report({ node, messageId: "late" });
          }
        }
      },
    };
  },
});
