import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree, Scope, Variable } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";

type Range = readonly [start: number, end: number];

interface Placed {
  readonly around: ESTree.Node | null;
  readonly range: Range;
}

interface Place {
  readonly root: ESTree.Node;
  readonly path: string;
}

interface Written {
  readonly node: ESTree.Node;
  readonly target: ESTree.Node;
  readonly value: Range;
  readonly kind: "assigned" | "added" | "merged" | "handed";
}

interface Late extends Written, Place {
  readonly around: ESTree.Node;
}

interface Found {
  readonly waits: Array<Placed>;
  readonly tests: Array<Placed & { readonly holds: Range | null }>;
  readonly held: Array<{ readonly names: ReadonlyArray<string>; readonly range: Range }>;
  readonly names: Array<{ readonly name: string; readonly range: Range }>;
  readonly exits: Array<Range>;
  readonly members: Array<ESTree.MemberExpression>;
  readonly writes: Array<Written>;
  readonly setters: Array<{ readonly name: string; readonly within: Range }>;
}

const CONTINUATIONS: ReadonlySet<string> = new Set(["then", "catch", "finally"]);

const ADDS: ReadonlySet<string> = new Set(["add", "push", "set", "splice", "unshift"]);

const ABORTED = "aborted";

const MAX_ALIAS_DEPTH = 4;

function functionAround(node: ESTree.Node): ESTree.Node | null {
  const { parent } = node;

  if (parent === null) return null;

  return parent.type === "FunctionDeclaration" ||
    parent.type === "FunctionExpression" ||
    parent.type === "ArrowFunctionExpression"
    ? parent
    : functionAround(parent);
}

function memberName({ computed, property }: ESTree.MemberExpression): string | null {
  if (computed) return null;

  if (property.type === "PrivateIdentifier") return `#${property.name}`;

  return property.type === "Identifier" ? property.name : null;
}

function aliased(
  context: Context,
  node: ESTree.Expression | ESTree.Super,
  depth = 0,
): ESTree.Expression | ESTree.Super {
  const definition = node.type === "Identifier" ? definitionOf(context, node) : null;

  if (
    depth > MAX_ALIAS_DEPTH ||
    definition?.node.type !== "VariableDeclarator" ||
    definition.node.id.type !== "Identifier" ||
    definition.parent?.type !== "VariableDeclaration" ||
    definition.parent.kind !== "const"
  ) {
    return node;
  }

  const { init } = definition.node;

  return init?.type === "ThisExpression" ||
    init?.type === "Identifier" ||
    init?.type === "MemberExpression"
    ? aliased(context, init, depth + 1)
    : node;
}

function placeOf(context: Context, node: ESTree.Node): Place | null {
  if (node.type === "ThisExpression") return { root: node, path: "this" };

  if (node.type === "Identifier") return { root: node, path: node.name };

  const name = node.type === "MemberExpression" ? memberName(node) : null;

  if (node.type !== "MemberExpression" || name === null) return null;

  const owner = placeOf(context, aliased(context, node.object));

  return owner === null ? null : { root: owner.root, path: `${owner.path}.${name}` };
}

function readPlace(context: Context, node: ESTree.MemberExpression): Place | null {
  return aliased(context, node.object).type === "MemberExpression" &&
    node.object.type === "Identifier"
    ? null
    : placeOf(context, node);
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

function isOuter(context: Context, around: ESTree.Node, { root }: Place): boolean {
  return (
    root.type === "ThisExpression" ||
    (root.type === "Identifier" &&
      outerVariables(context, around).some(({ name }) => name === root.name))
  );
}

function reachedFrom(found: Found, start: Range, since: Range): ReadonlyArray<Range> {
  const reached: Array<Range> = [start];

  for (const range of reached) {
    const used = new Set(
      found.names.filter((each) => within(each.range, range)).map(({ name }) => name),
    );

    for (const { names, range: init } of found.held) {
      if (
        !reached.includes(init) &&
        within(init, since) &&
        !within(range, init) &&
        names.some((name) => used.has(name))
      ) {
        reached.push(init);
      }
    }
  }

  return reached;
}

function looksAgain(context: Context, found: Found, late: Late, from: number): boolean {
  const { node, around, path, target, value, kind } = late;
  const since: Range = [from, node.range[1]];
  const variables = outerVariables(context, around).filter((variable) => isChangeable(variable));
  const reads = [
    ...found.members.flatMap((member) => {
      if (memberName(member) === ABORTED && within(member.range, since)) {
        return [{ path: ABORTED, range: member.range }];
      }

      const place =
        within(member.range, since) && !within(member.range, target.range)
          ? readPlace(context, member)
          : null;

      return place !== null && isOuter(context, around, place)
        ? [{ path: place.path, range: member.range }]
        : [];
    }),
    ...variables.flatMap(({ name, references }) =>
      references
        .filter((reference) => reference.isRead() && within(reference.identifier.range, since))
        .map(({ identifier }) => ({ path: name, range: identifier.range })),
    ),
  ];
  const isRead = (range: Range, only: string | null): boolean =>
    reachedFrom(found, range, since).some((reached) =>
      reads.some((read) => (only === null || read.path === only) && within(read.range, reached)),
    );

  return (
    isRead(value, kind === "handed" ? null : path) ||
    found.tests.some(
      ({ around: owner, range, holds }) =>
        owner === around &&
        within(range, since) &&
        (holds === null || within(node.range, holds)) &&
        isRead(range, null),
    )
  );
}

function isShared(context: Context, { root, around, target, kind }: Late): boolean {
  if (root.type === "ThisExpression") return kind !== "assigned" || target !== root;

  return (
    root.type === "Identifier" &&
    kind !== "added" &&
    outerVariables(context, around).some(
      (variable) =>
        variable.name === root.name &&
        (kind === "merged" || target !== root || isChangeable(variable)),
    )
  );
}

function setsField(context: Context, method: ESTree.Function): boolean {
  const names = new Set(
    method.params.flatMap((parameter) =>
      targetsOf(parameter).flatMap((each) => (each.type === "Identifier" ? [each.name] : [])),
    ),
  );

  return (
    !method.async &&
    (method.body?.body ?? []).some((statement) => {
      const set = statement.type === "ExpressionStatement" ? statement.expression : null;

      return (
        set?.type === "AssignmentExpression" &&
        set.left.type === "MemberExpression" &&
        placeOf(context, set.left)?.root.type === "ThisExpression" &&
        Array.from(context.sourceCode.getText(set.right).matchAll(/[\w$]+/gu)).some(([name]) =>
          names.has(name),
        )
      );
    })
  );
}

export const lateStateWriteRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a change of a field or an outer variable after a wait by code that does not look at the shared state again.",
    },
    messages: {
      late: "Other code may have changed this state during the wait before this line, and this line overwrites or outlives that change. After the wait, look at the state again: return when it has moved on, or compute the new value from the current one.",
    },
  },
  createOnce(context) {
    const found: Found = {
      waits: [],
      tests: [],
      held: [],
      names: [],
      exits: [],
      members: [],
      writes: [],
      setters: [],
    };

    const test = (node: ESTree.Expression, holds: Range | null): void => {
      found.tests.push({ around: functionAround(node), range: node.range, holds });
    };

    return {
      before() {
        for (const list of [
          found.waits,
          found.tests,
          found.held,
          found.names,
          found.exits,
          found.members,
          found.writes,
          found.setters,
        ]) {
          list.length = 0;
        }
      },
      AwaitExpression(node) {
        found.waits.push({ around: functionAround(node), range: node.range });
      },
      ForOfStatement(node) {
        if (node.await) {
          found.waits.push({ around: functionAround(node), range: node.right.range });
        }
      },
      IfStatement({ test: asked, consequent, range }) {
        const out = leaves(consequent);

        test(asked, out ? null : range);

        if (out) found.exits.push(consequent.range);
      },
      ConditionalExpression({ test: asked, range }) {
        test(asked, range);
      },
      LogicalExpression({ left, right }) {
        test(left, right.range);
      },
      Identifier({ name, range }) {
        found.names.push({ name, range });
      },
      VariableDeclarator({ id, init }) {
        if (init !== null) {
          found.held.push({
            names: targetsOf(id).flatMap((each) => (each.type === "Identifier" ? [each.name] : [])),
            range: init.range,
          });
        }
      },
      MemberExpression(node) {
        found.members.push(node);
      },
      MethodDefinition({ key, value, parent }) {
        const name = key.type === "PrivateIdentifier" ? `#${key.name}` : null;

        if (setsField(context, value)) {
          found.setters.push({
            name: name ?? (key.type === "Identifier" ? key.name : ""),
            within: parent.range,
          });
        }
      },
      AssignmentExpression(node) {
        if (isReset(node.right)) return;

        for (const target of targetsOf(node.left)) {
          found.writes.push({ node, target, value: node.right.range, kind: "assigned" });
        }
      },
      CallExpression(node) {
        const { callee, arguments: given } = node;
        const [first, last] = [given[0], given.at(-1)];

        if (callee.type !== "MemberExpression" || first === undefined || last === undefined) return;

        const name = memberName(callee) ?? "";
        const value: Range = [first.range[0], last.range[1]];

        if (callee.object.type === "ThisExpression") {
          found.writes.push({ node, target: callee, value, kind: "handed" });
        } else if (callee.object.type === "Identifier" && callee.object.name === "Object") {
          if (name === "assign") found.writes.push({ node, target: first, value, kind: "merged" });
        } else if (ADDS.has(name)) {
          found.writes.push({ node, target: callee.object, value, kind: "added" });
        }
      },
      "Program:exit"() {
        for (const written of found.writes) {
          const { node, target, value, kind } = written;
          const around = functionAround(node);
          const place = placeOf(context, target);

          if (around === null || place === null) continue;

          if (
            kind === "handed" &&
            !found.setters.some(
              (setter) => place.path === `this.${setter.name}` && within(node.range, setter.within),
            )
          ) {
            continue;
          }

          const late = { ...written, ...place, around };
          const from = waitBefore(found, late);

          if (
            node.type === "AssignmentExpression" &&
            node.operator !== "=" &&
            !waitsWithin(found, value)
          ) {
            continue;
          }

          if (from !== null && isShared(context, late) && !looksAgain(context, found, late, from)) {
            context.report({ node, messageId: "late" });
          }
        }
      },
    };
  },
});
