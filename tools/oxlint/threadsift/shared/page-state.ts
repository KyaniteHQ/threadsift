import type { ESTree } from "@oxlint/plugins";

import {
  calledMember,
  calledName,
  functionAround,
  isFunction,
  memberName,
  moduleFunctions,
  nodesIn,
  ownNodesOf,
} from "./tree-walk.ts";
import type { FunctionNode } from "./tree-walk.ts";

type Node = ESTree.Node;

interface Page {
  readonly program: ESTree.Program;
  readonly states: ReadonlySet<string>;
  readonly functions: ReadonlyMap<string, FunctionNode>;
  readonly counters: ReadonlySet<string>;
  readonly deferrals: ReadonlySet<string>;
}

export interface Late {
  readonly node: Node;
  readonly settle: FunctionNode | null;
}

export interface Starter {
  readonly name: string;
  readonly fn: FunctionNode;
  readonly waitsAt: number;
  readonly late: ReadonlyArray<Late>;
  readonly tests: boolean;
  readonly presses: boolean;
  readonly states: ReadonlySet<string>;
  readonly counters: ReadonlySet<string>;
}

function moduleNames(
  program: ESTree.Program,
  kept: (declaration: ESTree.VariableDeclaration, init: ESTree.Expression | null) => boolean,
): ReadonlySet<string> {
  return new Set(
    program.body.flatMap((statement) => {
      const declared = "declaration" in statement ? statement.declaration : statement;

      return declared?.type === "VariableDeclaration"
        ? declared.declarations.flatMap(({ id, init }) =>
            id.type === "Identifier" && kept(declared, init) ? [id.name] : [],
          )
        : [];
    }),
  );
}

function madeBy(program: ESTree.Program, maker: string): ReadonlySet<string> {
  return moduleNames(program, (_, init) => init !== null && calledName(init) === maker);
}

export function pageOf(program: ESTree.Program): Page {
  return {
    program,
    states: moduleNames(program, ({ kind }) => kind === "let"),
    functions: moduleFunctions(program),
    counters: madeBy(program, "newestRequest"),
    deferrals: madeBy(program, "deferWhileWorking"),
  };
}

function writtenName(node: Node): string | null {
  const target =
    node.type === "AssignmentExpression"
      ? node.left
      : node.type === "UpdateExpression"
        ? node.argument
        : null;

  return target?.type === "Identifier" ? target.name : null;
}

function statesWritten(
  page: Page,
  node: Node,
  seen: ReadonlySet<string> = new Set(),
): ReadonlyArray<string> {
  const written = writtenName(node);

  if (written !== null) return page.states.has(written) ? [written] : [];

  const called = calledName(node);
  const fn = page.functions.get(called ?? "");

  if (called === null || fn === undefined || fn.async || seen.has(called)) return [];

  const visited = new Set([...seen, called]);

  return ownNodesOf(fn).flatMap((each) => statesWritten(page, each, visited));
}

function writes(page: Page, node: Node): boolean {
  return statesWritten(page, node).length > 0;
}

function countersTaken(page: Page, fn: FunctionNode, before: number): ReadonlySet<string> {
  return new Set(
    ownNodesOf(fn).flatMap((node) => {
      const called = calledName(node);

      return called !== null && page.counters.has(called) && node.range[1] <= before
        ? [called]
        : [];
    }),
  );
}

function covers(outer: Node, inner: Node): boolean {
  return outer.range[0] <= inner.range[0] && inner.range[1] <= outer.range[1];
}

function settledBy(page: Page, answer: ESTree.Argument): FunctionNode | null {
  const name = answer.type === "Identifier" ? answer.name : calledName(answer);

  if (name !== null) return page.functions.get(name) ?? null;

  return isFunction(answer) ? answer : null;
}

function lateInThen(page: Page, call: ESTree.CallExpression): Array<Late> {
  return call.arguments.flatMap((node) => {
    const settle = settledBy(page, node);

    return settle !== null && nodesIn(settle).some((each) => writes(page, each))
      ? [{ node, settle }]
      : [];
  });
}

function lateAfter(page: Page, own: ReadonlyArray<Node>, wait: Node): Array<Late> {
  return own.flatMap((node) => {
    const follows = node.range[0] >= wait.range[1] || (node !== wait && covers(node, wait));

    if (!follows || !writes(page, node)) return [];

    const called = calledName(node);

    return [{ node, settle: called === null ? null : (page.functions.get(called) ?? null) }];
  });
}

export function exits(statement: ESTree.Statement | null): boolean {
  if (statement === null) return false;

  const last = statement.type === "BlockStatement" ? statement.body.at(-1) : statement;

  return last?.type === "ReturnStatement" || last?.type === "ThrowStatement";
}

function readsState(page: Page, fn: FunctionNode, test: Node): boolean {
  const aliases = new Set(
    ownNodesOf(fn).flatMap((node) =>
      node.type === "VariableDeclarator" &&
      node.id.type === "Identifier" &&
      node.init?.type === "Identifier" &&
      page.states.has(node.init.name)
        ? [node.id.name]
        : [],
    ),
  );

  return nodesIn(test).some((node) => {
    if (node.type !== "Identifier") return false;

    if (page.states.has(node.name) || aliases.has(node.name)) return true;

    const called = page.functions.get(node.name);

    return (
      called !== undefined &&
      nodesIn(called).some((each) => each.type === "Identifier" && page.states.has(each.name))
    );
  });
}

function readsKind(page: Page, test: Node): boolean {
  return nodesIn(test).some((node) => {
    const called = page.functions.get(calledName(node) ?? "");

    return [node, ...(called === undefined ? [] : nodesIn(called))].some(
      (each) => memberName(each) === "kind",
    );
  });
}

export function stateGuards(page: Page, fn: FunctionNode): Array<ESTree.IfStatement> {
  return ownNodesOf(fn).filter(
    (node): node is ESTree.IfStatement =>
      node.type === "IfStatement" &&
      exits(node.consequent) &&
      readsKind(page, node.test) &&
      readsState(page, fn, node.test),
  );
}

interface Waits {
  readonly wait: Node | undefined;
  readonly chained: Node | undefined;
  readonly at: number;
}

function waitsOf(own: ReadonlyArray<Node>): Waits {
  const wait = own.find((node) => node.type === "AwaitExpression");
  const chained = own.find(
    (node) => node.type === "CallExpression" && calledMember(node) === "then",
  );

  return {
    wait,
    chained,
    at: Math.min(...[wait, chained].flatMap((node) => node?.range[0] ?? [])),
  };
}

function starterOf(page: Page, name: string, fn: FunctionNode): Starter | null {
  const own = ownNodesOf(fn);
  const { wait, chained, at: waitsAt } = waitsOf(own);
  const late = [
    ...(wait === undefined ? [] : lateAfter(page, own, wait)),
    ...(chained?.type === "CallExpression" ? lateInThen(page, chained) : []),
  ];

  if (late.length === 0) return null;

  const guards = stateGuards(page, fn);

  const settled = late.flatMap(({ settle }) => (settle === null ? [] : nodesIn(settle)));

  return {
    name,
    fn,
    waitsAt,
    late,
    states: new Set([...own, ...settled].flatMap((node) => statesWritten(page, node))),
    counters: countersTaken(page, fn, waitsAt),
    tests: guards.some(({ range }) => range[0] < waitsAt),
    presses: own.some(
      (node) =>
        node.range[1] <= waitsAt &&
        writes(page, node) &&
        !guards.some((guard) => covers(guard, node)),
    ),
  };
}

function callsOf(page: Page, name: string): ReadonlyArray<Node> {
  return nodesIn(page.program).filter((node) => calledName(node) === name);
}

function startedByPress(page: Page, name: string): boolean {
  const calls = callsOf(page, name);

  return (
    calls.length > 0 &&
    calls.every((call) => {
      const caller = functionAround(call);

      if (caller === null) return false;

      const before = (node: Node): boolean => node.range[1] <= call.range[0];

      return (
        stateGuards(page, caller).some((guard) => before(guard)) &&
        ownNodesOf(caller).some((node) => before(node) && writes(page, node))
      );
    })
  );
}

function takenByCallers(page: Page, name: string): ReadonlyArray<string> {
  const taken = callsOf(page, name).map((call) => {
    const caller = functionAround(call);

    return caller === null ? new Set<string>() : countersTaken(page, caller, call.range[0]);
  });

  return [...page.counters].filter((counter) => taken.every((each) => each.has(counter)));
}

export function startersOf(page: Page): Array<Starter> {
  return [...page.functions].flatMap(([name, fn]) => {
    const starter = starterOf(page, name, fn);

    if (starter === null) return [];

    if (!startedByPress(page, name)) return [starter];

    const counters = new Set([...starter.counters, ...takenByCallers(page, name)]);

    return [{ ...starter, tests: true, presses: true, counters }];
  });
}

export function uncountedBy(press: Starter, starters: ReadonlyArray<Starter>): string | null {
  const counters = new Set(
    starters.flatMap((each) =>
      !each.presses && [...each.states].some((state) => press.states.has(state))
        ? [...each.counters]
        : [],
    ),
  );

  return [...counters].find((counter) => !press.counters.has(counter)) ?? null;
}

function says(test: Node, newest: boolean, checks: ReadonlySet<string>): boolean {
  if (test.type === "UnaryExpression" && test.operator === "!") {
    return says(test.argument, !newest, checks);
  }

  if (test.type === "LogicalExpression" && test.operator === (newest ? "&&" : "||")) {
    return says(test.left, newest, checks) || says(test.right, newest, checks);
  }

  return newest && checks.has(calledName(test) ?? "");
}

function onlyWhenNewest(
  own: ReadonlyArray<Node>,
  checks: ReadonlySet<string>,
  late: Node,
): boolean {
  return own.some((node) => {
    if (node.type !== "IfStatement") return false;

    const [, testedAt] = node.test.range;
    const waitsAgain = own.some(
      (each) =>
        each.type === "AwaitExpression" &&
        each.range[0] >= testedAt &&
        each.range[0] < late.range[1],
    );
    const inside = (branch: Node | null): boolean => branch !== null && covers(branch, late);

    return (
      !waitsAgain &&
      ((says(node.test, true, checks) && inside(node.consequent)) ||
        (says(node.test, false, checks) &&
          (inside(node.alternate) || (exits(node.consequent) && node.range[1] <= late.range[0]))))
    );
  });
}

export function appliesNewest(page: Page, { fn, waitsAt }: Starter, late: Node): boolean {
  const own = ownNodesOf(fn);
  const checks = new Set(
    own.flatMap((node) =>
      node.type === "VariableDeclarator" &&
      node.id.type === "Identifier" &&
      node.init !== null &&
      node.range[1] <= waitsAt &&
      page.counters.has(calledName(node.init) ?? "")
        ? [node.id.name]
        : [],
    ),
  );

  if (!isFunction(late)) return onlyWhenNewest(own, checks, late);

  const settling = ownNodesOf(late);

  return settling
    .filter((node) => writes(page, node))
    .every((node) => onlyWhenNewest(settling, checks, node));
}

export function defersIn(page: Page, guard: ESTree.IfStatement): boolean {
  return nodesIn(guard.consequent).some(
    (node) =>
      node.type === "CallExpression" &&
      node.callee.type === "MemberExpression" &&
      node.callee.object.type === "Identifier" &&
      page.deferrals.has(node.callee.object.name),
  );
}

export function startsPress(page: Page, fn: FunctionNode, guard: ESTree.IfStatement): boolean {
  const own = ownNodesOf(fn);
  const { at } = waitsOf(own);

  return own.some(
    (node) => node.range[0] >= guard.range[1] && node.range[1] <= at && writes(page, node),
  );
}
