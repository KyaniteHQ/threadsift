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
} from "./extension-modules.ts";
import type { Found, Module, Node } from "./extension-modules.ts";

const RUNS_IN_TAB = new Set(["defineContentScript", "defineUnlistedScript"]);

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

const problems = new Set(
  [...inTab].flatMap(([value, module]) =>
    nodesIn(value).flatMap((node) =>
      handsOverCallbacks(module, node)
        ? [
            `${module.path}:${String(lineOf(module, node))}: this runs in a tab and hands the page an object with functions in it. Firefox refuses the page access to them (Permission denied to access property), so it fails in Firefox only. Read or loop by hand, as readInTab does with getReader().`,
          ]
        : [],
    ),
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
