import { globSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";

import {
  FUNCTIONS,
  at,
  childrenOf,
  lineOf,
  listAt,
  modules,
  nameOf,
  nodesIn,
  paramNames,
  resolved,
} from "./extension-modules.ts";
import type { Found, Module, Node } from "./extension-modules.ts";

const ROOT = join(import.meta.dirname, "..");
const PAGES = "extension/entrypoints/**/*.html";
const MODULE_SCRIPT = /<script\b(?=[^>]*\btype="module")[^>]*\bsrc="(?<source>[^"]+)"/gu;
const CLOSES_WITH_FOCUS = /\/popup(?:\/index)?\.html$/u;
const WORKER = "extension/entrypoints/background.ts";
const WRITES =
  /^browser\.(?:permissions\.remove|storage\.\w+\.(?:set|remove|clear)|scripting\.(?:un)?registerContentScripts)$/u;
const FOLLOWED: ReadonlyArray<Readonly<{ reads: RegExp; events: ReadonlyArray<string> }>> = [
  {
    reads: /^browser\.permissions\.(?:contains|getAll)$/u,
    events: ["browser.permissions.onAdded", "browser.permissions.onRemoved"],
  },
  {
    reads: /^browser\.(?:storage\.\w+\.get|runtime\.(?:connect|sendMessage))$/u,
    events: ["browser.storage.onChanged"],
  },
];
const EVENTS = new Set(FOLLOWED.flatMap(({ events }) => events));

interface Listener {
  readonly event: string;
  readonly handler: Found;
}

function chainOf(node: Node | null): string {
  if (node?.type !== "MemberExpression") return nameOf(node);

  return `${chainOf(at(node, "object"))}.${nameOf(at(node, "property"))}`;
}

function referencesIn(node: Node, inCallbacks: boolean): ReadonlyArray<Node> {
  const below = childrenOf(node).filter(
    (child) =>
      (inCallbacks || !FUNCTIONS.has(child.type)) &&
      !(node.type === "MemberExpression" && child === at(node, "property")) &&
      !(node.type === "Property" && child === at(node, "key")),
  );

  return [node, ...below.flatMap((child) => referencesIn(child, inCallbacks))];
}

function usedFrom(
  start: Found,
  inCallbacks: boolean,
  without: ReadonlySet<Node> = new Set(),
): ReadonlyMap<Node, Module> {
  const used = new Map<Node, Module>([[start.value, start.module]]);

  for (const [value, module] of used) {
    for (const node of referencesIn(value, inCallbacks)) {
      const found = node.type === "Identifier" ? resolved(module, nameOf(node)) : null;

      if (
        found !== null &&
        FUNCTIONS.has(found.value.type) &&
        !used.has(found.value) &&
        !without.has(found.value)
      ) {
        used.set(found.value, found.module);
      }
    }
  }

  return used;
}

function browserCalls(value: Node, inCallbacks = true): ReadonlyArray<Node> {
  return referencesIn(value, inCallbacks).filter(
    (node) => node.type === "CallExpression" && chainOf(at(node, "callee")).startsWith("browser."),
  );
}

function callsNamed(value: Node, name: RegExp, inCallbacks = true): ReadonlyArray<Node> {
  return browserCalls(value, inCallbacks).filter((call) => name.test(chainOf(at(call, "callee"))));
}

function shown(module: Module, node: Node): string {
  const line = lineOf(module, node);

  return `${module.path}:${String(line)}: ${module.text.split("\n")[line - 1]?.trim() ?? ""}`;
}

function eventsHeardBy(call: Node, module: Module): ReadonlyArray<string> {
  const callee = at(call, "callee");
  const event = chainOf(callee).replace(/\.addListener$/u, "");

  if (EVENTS.has(event)) return [event];

  const helper = resolved(module, nameOf(callee))?.value;

  if (helper === undefined || !FUNCTIONS.has(helper.type)) return [];

  const params = paramNames(helper);

  return browserCalls(helper)
    .filter((inner) => listAt(inner, "arguments").some((argument) => params.has(nameOf(argument))))
    .flatMap((inner) => eventsHeardBy(inner, module));
}

function listenersIn(module: Module): ReadonlyArray<Listener> {
  return nodesIn(module.program).flatMap((node) => {
    const [handler] = node.type === "CallExpression" ? listAt(node, "arguments") : [];

    if (handler === undefined) return [];

    const found = FUNCTIONS.has(handler.type)
      ? { module, value: handler }
      : resolved(module, nameOf(handler));

    return found === null
      ? []
      : eventsHeardBy(node, module).map((event) => ({ event, handler: found }));
  });
}

function pageOf(entry: string): ReadonlyArray<Module> {
  const folder = entry.slice(0, entry.lastIndexOf("/") + 1);

  return [...modules.values()].filter(({ path }) => path.startsWith(folder));
}

function writtenByPage(entry: string): ReadonlyArray<string> {
  const used = new Map(
    pageOf(entry).flatMap((module) =>
      Array.from(usedFrom({ module, value: module.program }, true)),
    ),
  );

  return [...used].flatMap(([value, module]) =>
    callsNamed(value, WRITES).map(
      (call) =>
        `${shown(module, call)}\n  ${entry} writes this itself. The page can close half-way, and another page can change the same state. Send the change to the worker, which does the whole of it inside exclusive.`,
    ),
  );
}

function loadsOf(module: Module): ReadonlyArray<Readonly<{ call: Node; load: Found }>> {
  return referencesIn(module.program, false).flatMap((node) => {
    const load =
      node.type === "CallExpression" ? resolved(module, nameOf(at(node, "callee"))) : null;

    return load !== null && FUNCTIONS.has(load.value.type) ? [{ call: node, load }] : [];
  });
}

function startedOn(event: string, page: ReadonlyArray<Module>): ReadonlyMap<Node, Module> {
  return new Map(
    page
      .flatMap((module) => listenersIn(module))
      .flatMap((each) => (each.event === event ? Array.from(usedFrom(each.handler, true)) : [])),
  );
}

function goesStale(entry: string): ReadonlyArray<string> {
  const page = pageOf(entry);
  const follows = FOLLOWED.flatMap(({ reads, events }) =>
    events.map((event) => {
      const started = startedOn(event, page);
      const redraws = [...started].flatMap(([value, module]) =>
        page.includes(module) ? [value] : [],
      );

      return { reads, event, started, redraws: new Set(redraws) };
    }),
  );

  return page.flatMap((module) =>
    loadsOf(module).flatMap(({ call, load }) =>
      follows.flatMap(({ reads, event, started, redraws }) => {
        const unheard =
          !started.has(load.value) &&
          [...usedFrom(load, false, redraws).keys()].some(
            (value) => callsNamed(value, reads, false).length > 0,
          );

        return unheard
          ? [
              `${shown(module, call)}\n  The page shows this until it is closed, and does not read it again on ${event}. Start the same function from a listener for that event.`,
            ]
          : [];
      }),
    ),
  );
}

function missedAtStart(module: Module): ReadonlyArray<string> {
  const main = nodesIn(module.program).find(
    (node) => node.type === "Property" && nameOf(at(node, "key")) === "main",
  );
  const start = at(at(main ?? null, "value"), "body");

  if (start === null) throw new Error(`${module.path} has no main`);

  const calls = referencesIn(start, false).filter((node) => node.type === "CallExpression");
  const atStart = new Set(
    calls
      .filter((call) => !chainOf(at(call, "callee")).startsWith("browser."))
      .flatMap((call) => Array.from(usedFrom({ module, value: call }, true).keys())),
  );

  return listenersIn(module).flatMap(({ event, handler }) =>
    [...usedFrom(handler, true)].flatMap(([value, place]) =>
      atStart.has(value)
        ? []
        : callsNamed(value, WRITES).map(
            (call) =>
              `${shown(module, handler.value)}\n  ${event} starts a repair (${shown(place, call)}) that the start of the worker does not. The browser sends no event while the Extension is off, so start the same function in main too.`,
          ),
    ),
  );
}

function entriesOf(page: string): ReadonlyArray<string> {
  const scripts = [...readFileSync(join(ROOT, page), "utf8").matchAll(MODULE_SCRIPT)];
  const entries = scripts.map(({ groups }) =>
    posix.join(posix.dirname(page), groups?.["source"] ?? ""),
  );
  const unknown = entries.filter((entry) => !modules.has(entry));

  if (entries.length === 0 || unknown.length > 0) {
    throw new Error(`${page} starts no module that this check knows ${unknown.join(" ")}`);
  }

  return entries;
}

const pages = globSync(PAGES, { cwd: ROOT });
const worker = modules.get(WORKER);

if (worker === undefined || pages.length === 0) throw new Error("the Extension has moved");

const problems = new Set([
  ...pages.flatMap((page) => entriesOf(page)).flatMap((entry) => writtenByPage(entry)),
  ...pages
    .flatMap((page) => (CLOSES_WITH_FOCUS.test(page) ? [] : entriesOf(page)))
    .flatMap((entry) => goesStale(entry)),
  ...missedAtStart(worker),
]);

if (problems.size > 0) {
  process.stderr.write(`${[...problems].join("\n")}\n`);
  process.exit(1);
}
