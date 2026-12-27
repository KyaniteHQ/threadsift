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
  valueAt,
} from "./extension-modules.ts";
import type { Found, Module, Node } from "./extension-modules.ts";

const READS_ANSWER = new Set(["json", "text", "arrayBuffer", "blob", "read"]);
const PROMISE_JOINS = new Set(["all", "race", "any"]);

interface Place {
  readonly module: Module;
  readonly params: ReadonlySet<string>;
}

interface Verdict {
  readonly itself: boolean;
  readonly callsParam: boolean;
}

function unguardedIn(node: Node): ReadonlyArray<Node> {
  if (FUNCTIONS.has(node.type)) return [node];

  const caught = node.type === "TryStatement" && at(node, "handler") !== null;
  const block = at(node, "block");

  return [
    node,
    ...childrenOf(node)
      .filter((child) => !caught || child !== block)
      .flatMap((child) => unguardedIn(child)),
  ];
}

const verdicts = new Map<Node, Verdict>();

function either(first: Verdict, second: Verdict): Verdict {
  return {
    itself: first.itself || second.itself,
    callsParam: first.callsParam || second.callsParam,
  };
}

const NEVER: Verdict = { itself: false, callsParam: false };
const REJECTS: Verdict = { itself: true, callsParam: false };
const LIKE_PARAM: Verdict = { itself: false, callsParam: true };

function anyOf(all: ReadonlyArray<Verdict>): Verdict {
  return all.reduce((sum, each) => either(sum, each), NEVER);
}

function givenFunction(argument: Node, place: Place, unknown: Verdict): Verdict {
  if (FUNCTIONS.has(argument.type)) {
    return functionVerdict({ module: place.module, value: argument });
  }

  if (argument.type !== "Identifier") return NEVER;

  if (place.params.has(nameOf(argument))) return LIKE_PARAM;

  const found = resolved(place.module, nameOf(argument));

  if (found === null) return unknown;

  return FUNCTIONS.has(found.value.type) ? functionVerdict(found) : NEVER;
}

function settledBy(callback: Node, place: Place): Verdict {
  const found = FUNCTIONS.has(callback.type)
    ? { module: place.module, value: callback }
    : resolved(place.module, nameOf(callback));
  const body = found !== null && FUNCTIONS.has(found.value.type) ? at(found.value, "body") : null;
  const throws = body !== null && unguardedIn(body).some(({ type }) => type === "ThrowStatement");

  return throws ? REJECTS : givenFunction(callback, place, NEVER);
}

function memberCall(call: Node, callee: Node, place: Place): Verdict {
  const method = nameOf(at(callee, "property"));
  const object = at(callee, "object");
  const args = listAt(call, "arguments");

  const [first, second] = args.map((argument) => settledBy(argument, place));

  if (method === "catch") return first ?? rejection(object, place);

  if (method === "then" || method === "finally") {
    const unhandled = second ?? rejection(object, place);

    return first === undefined ? unhandled : either(unhandled, first);
  }

  if (nameOf(object) === "Promise") {
    if (method === "reject") return REJECTS;

    return PROMISE_JOINS.has(method)
      ? anyOf(
          nodesIn(call)
            .filter((node) => node !== call && node.type === "CallExpression")
            .map((node) => rejection(node, place)),
        )
      : NEVER;
  }

  if (READS_ANSWER.has(method) || nodesIn(callee).some((node) => nameOf(node) === "browser")) {
    return REJECTS;
  }

  return anyOf(args.map((argument) => givenFunction(argument, place, NEVER)));
}

function namedCall(call: Node, name: string, place: Place): Verdict {
  const args = listAt(call, "arguments");

  if (name === "fetch") return REJECTS;

  if (place.params.has(name)) return LIKE_PARAM;

  const found = resolved(place.module, name);

  if (found === null || !FUNCTIONS.has(found.value.type)) {
    return anyOf(args.map((argument) => givenFunction(argument, place, NEVER)));
  }

  const verdict = functionVerdict(found);

  return verdict.callsParam
    ? either(
        { itself: verdict.itself, callsParam: false },
        anyOf(args.map((argument) => givenFunction(argument, place, REJECTS))),
      )
    : verdict;
}

function rejection(node: Node | null, place: Place): Verdict {
  if (node === null) return NEVER;

  switch (node.type) {
    case "AwaitExpression":
    case "ParenthesizedExpression":
      return rejection(at(node, "argument") ?? at(node, "expression"), place);
    case "ConditionalExpression":
      return either(
        rejection(at(node, "consequent"), place),
        rejection(at(node, "alternate"), place),
      );
    case "CallExpression": {
      const callee = at(node, "callee");

      if (callee?.type === "MemberExpression") return memberCall(node, callee, place);

      return namedCall(node, nameOf(callee), place);
    }
    default:
      return NEVER;
  }
}

function rejectsHere(node: Node, isAsync: boolean, place: Place): Verdict {
  switch (node.type) {
    case "AwaitExpression":
    case "ReturnStatement":
      return rejection(at(node, "argument"), place);
    case "ThrowStatement":
      return isAsync ? REJECTS : NEVER;
    default:
      return NEVER;
  }
}

function functionVerdict({ module, value }: Found): Verdict {
  const known = verdicts.get(value);

  if (known !== undefined) return known;

  verdicts.set(value, NEVER);

  const place = { module, params: paramNames(value) };
  const body = at(value, "body");
  const verdict =
    body === null || body.type === "BlockStatement"
      ? anyOf(
          (body === null ? [] : unguardedIn(body)).map((node) =>
            rejectsHere(node, valueAt(value, "async") === true, place),
          ),
        )
      : rejection(body, place);

  verdicts.set(value, verdict);

  return verdict;
}

function droppedIn(module: Module): ReadonlyArray<string> {
  const place = { module, params: new Set<string>() };

  return nodesIn(module.program).flatMap((node) => {
    if (node.type !== "UnaryExpression" || valueAt(node, "operator") !== "void") return [];

    const { itself, callsParam } = rejection(at(node, "argument"), place);

    if (!itself && !callsParam) return [];

    const line = lineOf(module, node);

    return [`${module.path}:${String(line)}: ${module.text.split("\n")[line - 1]?.trim() ?? ""}`];
  });
}

const dropped = [...modules.values()].flatMap((module) => droppedIn(module));

if (dropped.length > 0) {
  process.stderr.write(
    `${dropped.join("\n")}\n${String(dropped.length)} started promises can reject with nobody to see it: the page or the Extension's worker stops half-way and logs nothing. Catch the error inside the function that is started, log it with logFailure and leave a state that the page can show.\n`,
  );
  process.exit(1);
}
