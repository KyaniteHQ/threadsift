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

type Keys = ReadonlySet<string>;

const PRESS_EVENTS = new Set(["click", "submit", "keydown", "keyup", "pointerdown", "change"]);
const PRESS_PROPERTY = /^on(?:click|submit|keydown|keyup|pointerdown|change)$/u;
const MAKES_BUTTON = /button$/iu;
const LISTENS = /^(?:addListener|addEventListener|on[A-Z]\w*)$/u;
const SWITCHES_OFF = new Set(["disabled", "inert"]);
const HARMLESS_TWICE = new Set(["openOptionsPage", "writeText"]);

export interface Page {
  readonly program: ESTree.Program;
  readonly states: Keys;
  readonly functions: ReadonlyMap<string, FunctionNode>;
  readonly listeners: ReadonlyArray<FunctionNode>;
  readonly counters: Keys;
  readonly deferrals: Keys;
}

export interface Press {
  readonly path: ReadonlyArray<FunctionNode>;
  readonly fn: FunctionNode;
  readonly wait: Node;
  readonly guarded: boolean;
  readonly states: Keys;
  readonly counters: Keys;
}

export interface Refresh {
  readonly fn: FunctionNode;
  readonly waitsAt: number;
  readonly late: ReadonlyArray<Node>;
  readonly states: Keys;
  readonly counters: Keys;
}

function moduleNames(
  program: ESTree.Program,
  kept: (declaration: ESTree.VariableDeclaration, init: ESTree.Expression | null) => boolean,
): Keys {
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

function madeBy(program: ESTree.Program, maker: string): Keys {
  return moduleNames(program, (_, init) => init !== null && calledName(init) === maker);
}

function listenersIn(program: ESTree.Program): ReadonlyArray<FunctionNode> {
  return nodesIn(program).flatMap((node) =>
    node.type === "CallExpression" &&
    LISTENS.test(calledMember(node) ?? calledName(node) ?? "") &&
    pressHandlers(node).length === 0
      ? node.arguments.filter((argument) => isFunction(argument))
      : [],
  );
}

export function pageOf(program: ESTree.Program): Page {
  return {
    program,
    states: moduleNames(program, ({ kind }) => kind === "let"),
    functions: moduleFunctions(program),
    listeners: listenersIn(program),
    counters: madeBy(program, "newestRequest"),
    deferrals: madeBy(program, "deferWhileWorking"),
  };
}

function placeOf(page: Page, node: Node): string | null {
  if (node.type === "Identifier") return page.states.has(node.name) ? node.name : null;

  if (node.type !== "MemberExpression" || node.object.type !== "Identifier") return null;

  const { name } = node.object;

  return page.states.has(name) ? name : `${name}.${memberName(node) ?? ""}`;
}

function calledFunction(page: Page, node: Node): FunctionNode | null {
  return page.functions.get(calledName(node) ?? "") ?? null;
}

function changedPlace(page: Page, node: Node): string | null {
  if (node.type === "AssignmentExpression") return placeOf(page, node.left);

  if (node.type === "UpdateExpression") return placeOf(page, node.argument);

  const fills = calledMember(node) === "add" || calledMember(node) === "set";

  return fills && node.type === "CallExpression" && node.callee.type === "MemberExpression"
    ? (placeOf(page, node.callee.object) ?? `${nameOf(node.callee.object)}.has`)
    : null;
}

function nameOf(node: Node): string {
  return node.type === "Identifier" ? node.name : "";
}

function written(
  page: Page,
  node: Node,
  seen: ReadonlySet<FunctionNode> = new Set(),
): ReadonlyArray<string> {
  const place = changedPlace(page, node);

  if (place !== null) return [place];

  const fn = calledFunction(page, node);

  if (fn === null || fn.async || seen.has(fn)) return [];

  const visited = new Set([...seen, fn]);

  return ownNodesOf(fn).flatMap((each) => written(page, each, visited));
}

function writesState(page: Page, node: Node): boolean {
  return written(page, node).some((place) => page.states.has(place));
}

function read(page: Page, scope: Node, test: Node, depth = 0): Keys {
  const aliases = new Map(
    nodesIn(scope).flatMap((node) => {
      const place =
        node.type === "VariableDeclarator" && node.init !== null ? placeOf(page, node.init) : null;

      return node.type === "VariableDeclarator" && node.id.type === "Identifier" && place !== null
        ? [[node.id.name, place] as const]
        : [];
    }),
  );

  return new Set(
    nodesIn(test).flatMap((node) => {
      const place = placeOf(page, node) ?? aliases.get(nameOf(node));

      if (place !== undefined) return [place];

      const fn = depth > 2 ? null : calledFunction(page, node);

      return fn === null ? [] : Array.from(read(page, fn, fn, depth + 1));
    }),
  );
}

function covers(outer: Node, inner: Node): boolean {
  return outer.range[0] <= inner.range[0] && inner.range[1] <= outer.range[1];
}

function isBefore(node: Node, limit: Node): boolean {
  return node.range[1] <= limit.range[0];
}

function exits(statement: ESTree.Statement | null): boolean {
  if (statement === null) return false;

  const last = statement.type === "BlockStatement" ? statement.body.at(-1) : statement;

  return last?.type === "ReturnStatement" || last?.type === "ThrowStatement";
}

function ifsOf(fn: FunctionNode): ReadonlyArray<ESTree.IfStatement> {
  return ownNodesOf(fn).filter((node): node is ESTree.IfStatement => node.type === "IfStatement");
}

function waits(page: Page, fn: FunctionNode, seen: ReadonlySet<FunctionNode>): boolean {
  return (
    !seen.has(fn) &&
    ownNodesOf(fn).some((node) => isWait(node) || startsWait(page, node, new Set([...seen, fn])))
  );
}

function isWait(node: Node): boolean {
  if (node.type !== "AwaitExpression") return calledMember(node) === "then";

  return !HARMLESS_TWICE.has(calledMember(node.argument) ?? "");
}

function startsWait(page: Page, node: Node, seen: ReadonlySet<FunctionNode>): boolean {
  const fn = calledFunction(page, node);

  return fn !== null && waits(page, fn, seen);
}

function firstWait(page: Page, fn: FunctionNode): Node | null {
  const found = ownNodesOf(fn).filter(
    (node) => isWait(node) || startsWait(page, node, new Set([fn])),
  );
  const [first] = found.toSorted((one, other) => one.range[1] - other.range[1]);

  if (first?.type !== "AwaitExpression") return first ?? null;

  return found.find((node) => node !== first && covers(first, node) && !isWait(node)) ?? first;
}

function switchesOff(page: Page, node: Node, seen: ReadonlySet<FunctionNode> = new Set()): boolean {
  if (node.type === "AssignmentExpression" && SWITCHES_OFF.has(memberName(node.left) ?? "")) {
    return !(node.right.type === "Literal" && node.right.value === false);
  }

  if (node.type === "CallExpression" && calledMember(node) === "setAttribute") {
    const [name] = node.arguments;

    return name?.type === "Literal" && SWITCHES_OFF.has(String(name.value));
  }

  const fn = calledFunction(page, node);

  return (
    fn !== null &&
    !fn.async &&
    !seen.has(fn) &&
    ownNodesOf(fn).some((each) => switchesOff(page, each, new Set([...seen, fn])))
  );
}

function refusesSecond(page: Page, fn: FunctionNode, wait: Node): boolean {
  const before = ownNodesOf(fn).filter((node) => isBefore(node, wait));
  const marks = new Set(before.flatMap((node) => written(page, node)));
  const tests = ifsOf(fn).filter(
    ({ consequent, range, test }) =>
      test.range[1] <= wait.range[0] &&
      (exits(consequent) ? range[1] <= wait.range[0] : covers(consequent, wait)),
  );

  return (
    before.some((node) => switchesOff(page, node)) ||
    tests.some(({ test }) => [...read(page, fn, test)].some((place) => marks.has(place)))
  );
}

function countersIn(
  page: Page,
  nodes: ReadonlyArray<Node>,
  seen: ReadonlySet<FunctionNode> = new Set(),
): Keys {
  return new Set(
    nodes.flatMap((node) => {
      const called = calledName(node);
      const fn = calledFunction(page, node);

      if (called !== null && page.counters.has(called)) return [called];

      return fn === null || fn.async || seen.has(fn)
        ? []
        : Array.from(countersIn(page, ownNodesOf(fn), new Set([...seen, fn])));
    }),
  );
}

function pressOf(
  page: Page,
  fn: FunctionNode,
  passed: Readonly<Pick<Press, "path" | "guarded" | "states" | "counters">>,
): Press | null {
  const wait = firstWait(page, fn);

  if (wait === null) return null;

  const before = ownNodesOf(fn).filter((node) => isBefore(node, wait));
  const own = {
    path: [...passed.path, fn],
    guarded:
      passed.guarded ||
      refusesSecond(page, fn, wait) ||
      ticketsOf(page, fn, wait.range[0]).size > 0,
    states: new Set([...passed.states, ...before.flatMap((node) => written(page, node))]),
    counters: new Set([...passed.counters, ...countersIn(page, before)]),
  };
  const next = calledFunction(page, wait);

  return next !== null && !own.path.includes(next)
    ? pressOf(page, next, own)
    : { ...own, fn, wait };
}

function handlersIn(page: Page): ReadonlyArray<FunctionNode> {
  return nodesIn(page.program).flatMap((node) => {
    const given = pressHandlers(node);

    return given.flatMap((handler) => {
      if (isFunction(handler)) return [handler];

      return page.functions.get(nameOf(handler)) ?? [];
    });
  });
}

function pressHandlers(node: Node): ReadonlyArray<Node> {
  if (node.type === "AssignmentExpression") {
    return PRESS_PROPERTY.test(memberName(node.left) ?? "") ? [node.right] : [];
  }

  if (node.type !== "CallExpression") return [];

  if (MAKES_BUTTON.test(calledName(node) ?? "")) return node.arguments;

  const [event, handler, options] = node.arguments;
  const once = nodesIn(node).some(
    (each) =>
      each.type === "Property" && covers(options ?? each, each) && nameOf(each.key) === "once",
  );

  return calledMember(node) === "addEventListener" &&
    event?.type === "Literal" &&
    PRESS_EVENTS.has(String(event.value)) &&
    handler !== undefined &&
    !(options !== undefined && once)
    ? [handler]
    : [];
}

export function pressesOf(page: Page): ReadonlyArray<Press> {
  const none = { path: [], guarded: false, states: new Set<string>(), counters: new Set<string>() };
  const presses = new Map<FunctionNode, Press>();

  for (const handler of handlersIn(page)) {
    const press = pressOf(page, handler, none);

    if (press !== null) presses.set(press.fn, press);
  }

  return [...presses.values()];
}

function settledBy(page: Page, answer: Node): FunctionNode | null {
  if (isFunction(answer)) return answer;

  return page.functions.get(answer.type === "Identifier" ? answer.name : "") ?? null;
}

function lateIn(page: Page, fn: FunctionNode, wait: Node): ReadonlyArray<Node> {
  if (wait.type === "CallExpression" && calledMember(wait) === "then") {
    return wait.arguments.filter((answer) => {
      const settle = settledBy(page, answer);

      return settle !== null && nodesIn(settle).some((node) => writesState(page, node));
    });
  }

  return ownNodesOf(fn).filter(
    (node) =>
      (node.range[0] >= wait.range[1] || (node !== wait && covers(node, wait))) &&
      writesState(page, node),
  );
}

export function refreshesOf(page: Page, presses: ReadonlyArray<Press>): ReadonlyArray<Refresh> {
  return [...page.functions.values(), ...page.listeners].flatMap((fn) => {
    const wait = ownNodesOf(fn).find((node) => isWait(node));

    if (
      wait === undefined ||
      refusesSecond(page, fn, wait) ||
      presses.some(({ path }) => path.includes(fn))
    ) {
      return [];
    }

    const late = lateIn(page, fn, wait);
    const settled = late.flatMap((node) =>
      node.type === "Identifier" || isFunction(node)
        ? nodesIn(settledBy(page, node) ?? node)
        : [node],
    );
    const before = ownNodesOf(fn).filter((node) => isBefore(node, wait));

    return late.length === 0
      ? []
      : [
          {
            fn,
            waitsAt: wait.range[0],
            late,
            states: new Set(settled.flatMap((node) => written(page, node))),
            counters: countersIn(page, before),
          },
        ];
  });
}

export function sharesState(page: Page, { states }: Refresh, press: Press): boolean {
  return [...states].some((state) => page.states.has(state) && press.states.has(state));
}

export function stepsAside(page: Page, { fn, waitsAt }: Refresh, press: Press): boolean {
  return ifsOf(fn).some(
    ({ consequent, range, test }) =>
      exits(consequent) &&
      range[1] <= waitsAt &&
      [...read(page, fn, test)].some((place) => press.states.has(place)),
  );
}

function ticketsOf(page: Page, fn: FunctionNode, before: number): Keys {
  return new Set(
    ownNodesOf(fn).flatMap((node) =>
      node.type === "VariableDeclarator" &&
      node.id.type === "Identifier" &&
      node.init !== null &&
      node.range[1] <= before &&
      page.counters.has(calledName(node.init) ?? "")
        ? [node.id.name]
        : [],
    ),
  );
}

function says(test: Node, newest: boolean, tickets: Keys): boolean {
  if (test.type === "UnaryExpression" && test.operator === "!") {
    return says(test.argument, !newest, tickets);
  }

  if (test.type === "LogicalExpression" && test.operator === (newest ? "&&" : "||")) {
    return says(test.left, newest, tickets) || says(test.right, newest, tickets);
  }

  return newest && tickets.has(calledName(test) ?? "");
}

function onlyWhenNewest(own: ReadonlyArray<Node>, tickets: Keys, late: Node): boolean {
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
      ((says(node.test, true, tickets) && inside(node.consequent)) ||
        (says(node.test, false, tickets) &&
          (inside(node.alternate) || (exits(node.consequent) && isBefore(node, late)))))
    );
  });
}

export function appliesNewest(page: Page, { fn, waitsAt }: Refresh, late: Node): boolean {
  const tickets = ticketsOf(page, fn, waitsAt);

  if (!isFunction(late)) return onlyWhenNewest(ownNodesOf(fn), tickets, late);

  const settling = ownNodesOf(late);

  return settling
    .filter((node) => writesState(page, node))
    .every((node) => onlyWhenNewest(settling, tickets, node));
}

function runsDeferred(page: Page, fn: FunctionNode): boolean {
  const nodes = nodesIn(page.program);
  const takes = (node: Node): boolean =>
    calledMember(node) === "take" &&
    node.type === "CallExpression" &&
    node.callee.type === "MemberExpression" &&
    page.deferrals.has(nameOf(node.callee.object));
  const taken = new Set(
    nodes.flatMap((node) =>
      node.type === "VariableDeclarator" && node.init !== null && takes(node.init)
        ? [nameOf(node.id)]
        : [],
    ),
  );

  return nodes.some((node) => {
    const [test, run] =
      node.type === "IfStatement"
        ? [node.test, node.consequent]
        : node.type === "LogicalExpression"
          ? [node.left, node.right]
          : [];

    return (
      test !== undefined &&
      run !== undefined &&
      nodesIn(test).some((each) => takes(each) || taken.has(nameOf(each))) &&
      nodesIn(run).some((each) => calledFunction(page, each) === fn)
    );
  });
}

function listensTo(page: Page, fn: FunctionNode): boolean {
  return nodesIn(page.program).some(
    (node) =>
      node.type === "CallExpression" &&
      LISTENS.test(calledMember(node) ?? calledName(node) ?? "") &&
      pressHandlers(node).length === 0 &&
      node.arguments.some((argument) => page.functions.get(nameOf(argument)) === fn),
  );
}

function answersEvents(page: Page, fn: FunctionNode): boolean {
  if (
    page.listeners.includes(fn) ||
    fn.parent.type === "ExportNamedDeclaration" ||
    runsDeferred(page, fn) ||
    listensTo(page, fn)
  ) {
    return true;
  }

  return page.program.body
    .flatMap((statement) => nodesIn(statement))
    .some((node) => {
      const around = functionAround(node);

      return (
        calledFunction(page, node) === fn &&
        around !== null &&
        around.parent.type === "CallExpression" &&
        pressHandlers(around.parent).length === 0
      );
    });
}

function runsAlways(fn: FunctionNode, node: Node): boolean {
  return ifsOf(fn).every(
    ({ consequent, alternate }) =>
      !covers(consequent, node) && !(alternate !== null && covers(alternate, node)),
  );
}

function readAgainBy(page: Page, { fn, wait }: Press): ReadonlySet<FunctionNode> {
  return new Set(
    ownNodesOf(fn).flatMap((node) =>
      isBefore(wait, node) && runsAlways(fn, node) ? (calledFunction(page, node) ?? []) : [],
    ),
  );
}

export function droppedEvents(
  page: Page,
  presses: ReadonlyArray<Press>,
): ReadonlyArray<ESTree.IfStatement> {
  const working = new Set(
    presses.flatMap(({ states }) => [...states].filter((state) => page.states.has(state))),
  );
  const readAgain = new Set(presses.flatMap((press) => [...readAgainBy(page, press)]));

  return [...page.functions.values(), ...page.listeners].flatMap((fn) => {
    if (presses.some(({ path }) => path.includes(fn)) || !answersEvents(page, fn)) return [];

    const statements = fn.body?.type === "BlockStatement" ? fn.body.body : [];
    const starts = [fn, ...ownNodesOf(fn).map((node) => calledFunction(page, node))];

    if (starts.some((each) => each !== null && readAgain.has(each))) return [];

    return statements.filter(
      (guard, index): guard is ESTree.IfStatement =>
        guard.type === "IfStatement" &&
        exits(guard.consequent) &&
        statements.slice(index + 1).some(({ type }) => type !== "ReturnStatement") &&
        [...read(page, fn, guard.test)].some((place) => working.has(place)) &&
        nodesIn(guard.consequent).every(
          ({ type }) => type !== "CallExpression" && type !== "AssignmentExpression",
        ),
    );
  });
}
