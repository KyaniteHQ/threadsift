import { lostNames } from "./extension-lost-names.ts";
import {
  FUNCTIONS,
  at,
  lineOf,
  listAt,
  modules,
  nameOf,
  nodesIn,
  resolved,
  usedFrom,
  valueAt,
} from "./extension-modules.ts";
import type { Found, Module, Node } from "./extension-modules.ts";

const RUNS_IN_TAB = new Set(["defineContentScript", "defineUnlistedScript"]);
const PAGE_OBJECTS = new Set(["globalThis", "self", "window"]);

function called(node: Node): string {
  const callee = at(node, "callee");

  return nameOf(callee?.type === "MemberExpression" ? at(callee, "property") : callee);
}

function callsOf(module: Module, name: (called: string) => boolean): ReadonlyArray<Node> {
  return nodesIn(module.program).filter(
    (node) => node.type === "CallExpression" && name(called(node)),
  );
}

function reachedFrom(entries: ReadonlyArray<Module>): ReadonlySet<Module> {
  const reached = new Set(entries);

  for (const { imports } of reached) {
    for (const { path } of imports.values()) {
      const module = modules.get(path);

      if (module !== undefined) reached.add(module);
    }
  }

  return reached;
}

function injectedIn(module: Module): ReadonlyArray<Found> {
  return callsOf(module, (name) => name === "executeScript").flatMap((call) =>
    listAt(call, "arguments")
      .flatMap((injection) => listAt(objectOf(module, injection) ?? injection, "properties"))
      .flatMap((property) => {
        const value = nameOf(at(property, "key")) === "func" ? at(property, "value") : null;

        if (value === null) return [];

        return FUNCTIONS.has(value.type)
          ? [{ module, value }]
          : (resolved(module, nameOf(value)) ?? { module, value });
      }),
  );
}

function objectOf(module: Module, argument: Node): Node | null {
  if (argument.type === "ObjectExpression") return argument;

  const declared = nodesIn(module.program).find(
    (node) =>
      node.type === "VariableDeclarator" &&
      nameOf(argument) !== "" &&
      nameOf(at(node, "id")) === nameOf(argument),
  );
  const init = at(declared ?? null, "init");

  return init?.type === "ObjectExpression" ? init : null;
}

function handsOverCallbacks(module: Module, node: Node): boolean {
  const toBrowser =
    (node.type === "NewExpression" && resolved(module, called(node)) === null) ||
    (node.type === "CallExpression" && called(node) === "addEventListener");

  return (
    toBrowser &&
    listAt(node, "arguments").some((argument) =>
      listAt(objectOf(module, argument) ?? argument, "properties").some((property) => {
        const value = at(property, "value");
        const found = value === null ? null : (resolved(module, nameOf(value))?.value ?? value);

        return found !== null && FUNCTIONS.has(found.type);
      }),
    )
  );
}

function madeAs(
  scopes: ReadonlyArray<Node>,
  expression: Node | null,
  followed: ReadonlySet<string> = new Set(),
): Node | null {
  const name = nameOf(expression);

  if (name === "" || followed.has(name)) return expression;

  const declared = scopes
    .flatMap((scope) => nodesIn(scope))
    .find((node) => node.type === "VariableDeclarator" && nameOf(at(node, "id")) === name);
  const init = at(declared ?? null, "init");

  return init === null ? expression : madeAs(scopes, init, new Set([...followed, name]));
}

function signalIn(scopes: ReadonlyArray<Node>, options: Node | null): Node | null {
  const made = madeAs(scopes, options);

  if (made === null) return null;

  if (made.type === "NewExpression" && called(made) === "Request") {
    return signalIn(scopes, listAt(made, "arguments")[1] ?? null);
  }

  if (made.type !== "ObjectExpression") return made;

  return listAt(made, "properties").reduce<Node | null>((signal, property) => {
    if (property.type === "SpreadElement") {
      return signalIn(scopes, at(property, "argument")) ?? signal;
    }

    return nameOf(at(property, "key")) === "signal" ? at(property, "value") : signal;
  }, null);
}

function heardBy(node: Node): boolean {
  if (node.type === "AssignmentExpression") {
    return nameOf(at(at(node, "left"), "property")).startsWith("on");
  }

  return (
    node.type === "CallExpression" && ["addEventListener", "addListener"].includes(called(node))
  );
}

function handedTo(listener: Node): ReadonlyArray<string> {
  const given =
    listener.type === "AssignmentExpression"
      ? [at(listener, "right")]
      : listAt(listener, "arguments");

  return given.map((each) => nameOf(each)).filter((name) => name !== "");
}

function neverAbortedFromOutside(scopes: ReadonlyArray<Node>, controller: string): boolean {
  const nodes = scopes.flatMap((scope) => nodesIn(scope));
  const made = nodes.some(
    (node) =>
      node.type === "VariableDeclarator" &&
      nameOf(at(node, "id")) === controller &&
      at(node, "init")?.type === "NewExpression" &&
      called(at(node, "init") ?? node) === "AbortController",
  );

  const listeners = nodes.filter((node) => heardBy(node));
  const named = new Set(listeners.flatMap((node) => handedTo(node)));
  const declared = nodes.filter(
    (node) =>
      (node.type === "VariableDeclarator" || node.type === "FunctionDeclaration") &&
      named.has(nameOf(at(node, "id"))),
  );
  const heard = new Set([...listeners, ...declared].flatMap((node) => nodesIn(node)));
  const kept = new Set(
    nodes.flatMap((node) => {
      const object = node.type === "MemberExpression" ? at(node, "object") : null;
      const property = nameOf(at(node, "property"));

      return object !== null &&
        (property === "signal" || (property === "abort" && !heard.has(node)))
        ? [object]
        : [];
    }),
  );
  return (
    made &&
    nodes.every(
      (node) =>
        nameOf(node) !== controller ||
        kept.has(node) ||
        nodes.some((each) => each.type === "VariableDeclarator" && at(each, "id") === node),
    )
  );
}

function endsOnlyByItself(scopes: ReadonlyArray<Node>, signal: Node | null): boolean {
  const made = madeAs(scopes, signal);

  if (made === null || nameOf(made) === "undefined") return true;

  if (made.type === "Literal") return valueAt(made, "value") === null;

  if (made.type === "MemberExpression" && nameOf(at(made, "property")) === "signal") {
    return neverAbortedFromOutside(scopes, nameOf(at(made, "object")));
  }

  if (made.type !== "CallExpression") return false;

  if (called(made) === "timeout") return true;

  const [joined] = listAt(made, "arguments");

  return (
    called(made) === "any" &&
    listAt(madeAs(scopes, joined ?? null) ?? made, "elements").every((each) =>
      endsOnlyByItself(scopes, each),
    )
  );
}

function isFetch(scopes: ReadonlyArray<Node>, callee: Node | null): boolean {
  const made = madeAs(scopes, callee);

  if (made?.type === "CallExpression") {
    return called(made) === "bind" && isFetch(scopes, at(at(made, "callee"), "object"));
  }

  return made?.type === "MemberExpression"
    ? PAGE_OBJECTS.has(nameOf(at(made, "object"))) && nameOf(at(made, "property")) === "fetch"
    : nameOf(made) === "fetch";
}

function cannotBeCalledOff(scopes: ReadonlyArray<Node>, node: Node): boolean {
  if (node.type === "NewExpression") return called(node) === "XMLHttpRequest";

  if (node.type !== "CallExpression" || !isFetch(scopes, at(node, "callee"))) return false;

  const [request, options] = listAt(node, "arguments");
  const made = madeAs(scopes, request ?? null);
  const init = made?.type === "NewExpression" ? listAt(made, "arguments")[1] : undefined;

  return endsOnlyByItself(
    scopes,
    signalIn(scopes, options ?? null) ?? signalIn(scopes, init ?? null),
  );
}

const all = [...modules.values()];
const entries = all.filter((module) => callsOf(module, (name) => RUNS_IN_TAB.has(name)).length > 0);
const others = reachedFrom(
  all.filter(
    (module) => module.path.startsWith("extension/entrypoints/") && !entries.includes(module),
  ),
);

if (entries.length === 0) throw new Error("no content script of the Extension was found");

const inTab = new Map([
  ...entries.flatMap((entry) =>
    Array.from(usedFrom({ module: entry, value: entry.program }, true)),
  ),
  ...all.flatMap((module) =>
    injectedIn(module).flatMap((found) => Array.from(usedFrom(found, true))),
  ),
  ...[...reachedFrom(entries)].flatMap((module) =>
    others.has(module) ? [] : [[module.program, module] as const],
  ),
]);

function problemsAt(scopes: ReadonlyArray<Node>, module: Module, node: Node): Array<string> {
  const place = `${module.path}:${String(lineOf(module, node))}: this runs in a tab and`;

  return [
    ...(handsOverCallbacks(module, node)
      ? [
          `${place} hands the page an object with functions in it. Firefox refuses the page access to them (Permission denied to access property), so it fails in Firefox only. Read or loop by hand, as readInTab does with getReader().`,
        ]
      : []),
    ...(cannotBeCalledOff(scopes, node)
      ? [
          `${place} starts a request that nothing outside the tab can call off, so it runs on after the worker has given up. Join its deadline with a signal that an event from the worker aborts, as readInTab does.`,
        ]
      : []),
  ];
}

const problems = new Set(
  [...inTab].flatMap(([value, module]) =>
    nodesIn(value).flatMap((node) => problemsAt([value, module.program], module, node)),
  ),
);

for (const { module, value } of all.flatMap((each) => injectedIn(each))) {
  if (!FUNCTIONS.has(value.type)) {
    problems.add(
      `${module.path}:${String(lineOf(module, value))}: this check cannot follow the function that is injected here. Write it, or its name, at executeScript.`,
    );
  }

  for (const name of lostNames(module.program, value)) {
    problems.add(
      `${module.path}:${String(lineOf(module, name))}: ${nameOf(name)} belongs to the module, and executeScript sends only the text of the function, so this throws a ReferenceError in the tab. Write it inside the function, or pass it in args.`,
    );
  }
}

if (problems.size > 0) {
  process.stderr.write(`${[...problems].join("\n")}\n`);
  process.exit(1);
}
