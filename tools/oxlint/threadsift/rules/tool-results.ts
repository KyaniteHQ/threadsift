import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { buildsOnlyWhenMissing } from "../shared/tool-builds.ts";
import {
  bindingOf,
  bodyOf,
  childCall,
  importedCall,
  initOf,
  isSame,
  sourceOf,
  unwrapped,
  valueIn,
} from "../shared/tool-calls.ts";
import {
  calledMethod,
  childrenOf,
  enclosing,
  FUNCTIONS,
  propertyOf,
  someWithin,
} from "../shared/tree.ts";

type Node = ESTree.Node;
type Call = ESTree.CallExpression;

const CAPTURING: ReadonlySet<string | null> = new Set([
  "exec",
  "execFile",
  "execFileSync",
  "execSync",
  "spawnSync",
]);
const COLOURED = /^(?:npx|pnpm|oxfmt|oxlint|tsc|vite|vitest|wrangler)\b|node_modules\/\.bin\//u;
const MATCHERS: ReadonlySet<string | null> = new Set([
  "endsWith",
  "exec",
  "includes",
  "match",
  "matchAll",
  "startsWith",
  "test",
]);
const LOOPS: ReadonlySet<string> = new Set([
  "ForInStatement",
  "ForOfStatement",
  "ForStatement",
  "WhileStatement",
]);
const UTIL: ReadonlySet<string> = new Set(["node:util"]);
const EXPRESSION = /Expression(?:Statement)?$/u;
const PRINTS = /^(?:console\.(?:error|warn)|process\.stderr\.write)$/u;
const SAYS = /^(?:console\.\w+|process\.std(?:err|out)\.write)$/u;

const REMOTE =
  /(?:^|\s)(?:gh|skopeo|crane|curl|wget) \S|\bmanifest inspect\b|\bimagetools inspect\b|(?:^|\s)git (?:\S+ )*(?:clone|fetch|ls-remote|pull|push)\b/u;
const READ_ERRORS: ReadonlySet<string | null> = new Set(["error", "stderr"]);

const isZero = (node: Node | undefined): boolean => node?.type === "Literal" && node.value === 0;

function setsResultAt(inner: Node): boolean {
  if (inner.type === "ThrowStatement") return true;
  if (inner.type === "AssignmentExpression") {
    return propertyOf(inner.left) === "exitCode" && !isZero(inner.right);
  }

  return (
    inner.type === "CallExpression" &&
    calledMethod(inner) === "exit" &&
    inner.arguments.length > 0 &&
    !isZero(inner.arguments[0])
  );
}

function setsResult(context: Context, node: Node, about: ReadonlySet<string>, depth = 2): boolean {
  const inside = (inner: Node | null): boolean =>
    inner !== null && setsResult(context, inner, about, depth);

  if (setsResultAt(node)) return true;
  if (FUNCTIONS.has(node.type)) return false;

  if (node.type === "IfStatement") {
    const isAboutThis = [...namesUnder(context, node.test)].some((name) => about.has(name));

    return isAboutThis
      ? inside(node.consequent) || inside(node.alternate)
      : inside(node.consequent) && inside(node.alternate);
  }

  if (node.type === "CallExpression" && depth > 0) {
    const body = bodyOf(context, node.callee);

    if (
      body !== null &&
      "body" in body &&
      body.body !== null &&
      "type" in body.body &&
      setsResult(context, body.body, about, depth - 1)
    ) {
      return true;
    }
  }

  return childrenOf(node).some((child) => inside(child));
}

function namesUnder(context: Context, node: Node, depth = 2): ReadonlySet<string> {
  const names = new Set<string>();

  someWithin(node, (inner) => {
    if (inner.type !== "Identifier") return false;

    const name = bindingOf(context, inner);
    const init = depth > 0 ? initOf(context, inner) : null;

    if (name !== null && name.includes(" ")) names.add(name);
    if (init !== null && !FUNCTIONS.has(init.type)) {
      for (const each of namesUnder(context, init, depth - 1)) names.add(each);
    }

    return false;
  });

  return names;
}

function conditionOf(node: Node): Node | null {
  if (node.type === "IfStatement" || node.type === "ForStatement") return node.test;

  return node.type === "ForOfStatement" ? node.right : null;
}

function reportsFailure(context: Context, said: Node, root: Node): boolean {
  const about = new Set<string>();

  for (let node = said; ;) {
    const condition = conditionOf(node);

    if (condition !== null) for (const name of namesUnder(context, condition)) about.add(name);
    if (EXPRESSION.test(node.type) && setsResult(context, node, about)) return true;

    const parent: Node | null = node.parent;
    const siblings =
      parent !== null && "body" in parent && Array.isArray(parent.body) ? parent.body : [];

    if (siblings.some((sibling) => sibling !== node && setsResult(context, sibling, about))) {
      return true;
    }
    if (parent === null || node === root || isSame(node, root)) return false;
    node = parent;
  }
}

function runsColoured(context: Context, call: Call): boolean {
  if (!CAPTURING.has(childCall(context, call))) return false;

  const [command, words] = call.arguments;
  const texts = [command, ...(words?.type === "ArrayExpression" ? words.elements : [])];
  const coloured = texts.some(
    (each) =>
      each !== null &&
      each !== undefined &&
      someWithin(
        each,
        (inner) =>
          inner.type === "Literal" && typeof inner.value === "string" && COLOURED.test(inner.value),
      ),
  );

  return (
    coloured &&
    !call.arguments.some((each) => {
      const environment = valueIn(context, each, "env");

      return (
        environment !== null &&
        (valueIn(context, environment, "NO_COLOR") !== null ||
          valueIn(context, environment, "FORCE_COLOR") !== null)
      );
    })
  );
}

function wordsOf(context: Context, passed: Node): ReadonlyArray<string> {
  const value = sourceOf(context, passed);

  if (value.type === "ArrayExpression") {
    return value.elements.flatMap((each) => (each === null ? [] : wordsOf(context, each)));
  }

  return value.type === "Literal" && typeof value.value === "string" ? [value.value] : [];
}

const asksRemote = (context: Context, node: Node): boolean =>
  someWithin(node, (inner) => {
    if (inner.type !== "CallExpression") return false;

    const callee = inner.callee.type === "Identifier" ? inner.callee.name : "";
    const words = inner.arguments.flatMap((each) => wordsOf(context, each));

    return REMOTE.test([callee, ...words].join(" "));
  });

function hidesError(context: Context, handler: Node, error: Node | null | undefined): boolean {
  const name = bindingOf(context, error);

  return (
    !setsResult(context, blockOf(handler), new Set()) &&
    !someWithin(handler, (inner) => setsResultAt(inner)) &&
    (error === null ||
      error === undefined ||
      (name !== null &&
        !someWithin(
          blockOf(handler),
          (inner) => inner.type === "Identifier" && bindingOf(context, inner) === name,
        )))
  );
}

function dropsStderr(context: Context, call: Call): boolean {
  const scope = enclosing(call, FUNCTIONS) ?? context.sourceCode.ast;

  return (
    childCall(context, call) === "spawnSync" &&
    asksRemote(context, call) &&
    !call.arguments.some((each) => {
      const stdio = valueIn(context, each, "stdio");

      return stdio !== null && context.sourceCode.getText(stdio).includes("inherit");
    }) &&
    !someWithin(scope, (inner) => READ_ERRORS.has(propertyOf(inner)))
  );
}

const blockOf = (node: Node): Node =>
  "body" in node && node.body !== null && typeof node.body === "object" && "type" in node.body
    ? node.body
    : node;

export const toolResultsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require a tool to report a failure in its exit code, and to read the output of another tool without its colours.",
    },
    messages: {
      silent:
        "The tool prints this failure and still exits with 0, so its caller takes it for a success. Set process.exitCode = 1, or throw.",
      hidden:
        'A remote that does not answer looks like an answer here, because the error of the call is dropped. Read the error and go on only for the one that means "not there"; throw every other one.',
      stale:
        "This builds only when an earlier result is missing, so a later run uses what an earlier one left after the sources changed. Build every time and let the build tool keep its own cache.",
      coloured:
        "This output is searched with a pattern, and FORCE_COLOR puts colour codes between its words. Pass it through stripVTControlCharacters (node:util) first.",
    },
  },
  createOnce(context) {
    const printsIn = (node: Node, prints = PRINTS): ReadonlyArray<Node> => {
      const found: Array<Node> = [];

      someWithin(node, (inner) => {
        if (inner !== node && FUNCTIONS.has(inner.type)) return false;
        if (
          inner.type === "CallExpression" &&
          prints.test(context.sourceCode.getText(inner.callee))
        ) {
          found.push(inner);
        }

        return false;
      });

      return found;
    };
    const fails = (root: Node, prints = PRINTS): boolean =>
      printsIn(root, prints).every((said) => reportsFailure(context, said, root));
    const checkHandler = (handler: Node): void => {
      const says = printsIn(handler, SAYS).length > 0;

      if (says ? !fails(handler, SAYS) : !setsResult(context, blockOf(handler), new Set())) {
        context.report({ node: handler, messageId: "silent" });
      }
    };
    const checkStatements = (statements: ReadonlyArray<Node>, always: boolean): void => {
      for (const statement of statements) {
        if (statement.type === "TryStatement" && statement.handler !== null) {
          if (always || printsIn(statement.handler, SAYS).length > 0) {
            checkHandler(statement.handler);
          }
        } else if (
          (statement.type === "IfStatement" || LOOPS.has(statement.type)) &&
          !fails(statement)
        ) {
          context.report({ node: statement, messageId: "silent" });
        }
      }
    };
    const checkRun = (start: Node): void => {
      const run = unwrapped(start.type === "UnaryExpression" ? start.argument : start);

      if (run.type !== "CallExpression") return;

      const handler =
        calledMethod(run) === "catch"
          ? run.arguments[0]
          : calledMethod(run) === "then"
            ? run.arguments[1]
            : undefined;
      const answer = handler === undefined ? null : bodyOf(context, handler);

      if (answer !== null) checkHandler(answer);
      if (handler !== undefined && SAYS.test(context.sourceCode.getText(handler))) {
        context.report({ node: handler, messageId: "silent" });
      }
      if (run.callee.type === "MemberExpression") checkRun(run.callee.object);

      const body = bodyOf(context, run.callee);
      const block = body === null ? null : blockOf(body);

      if (block?.type === "BlockStatement") checkStatements(block.body, false);
    };

    return {
      Program(program) {
        checkStatements(program.body, true);

        for (const statement of program.body) {
          if (statement.type === "ExpressionStatement") checkRun(statement.expression);
        }
      },
      CatchClause(handler) {
        if (
          handler.parent.type === "TryStatement" &&
          asksRemote(context, handler.parent.block) &&
          hidesError(context, handler, handler.param)
        ) {
          context.report({ node: handler, messageId: "hidden" });
        }
      },
      CallExpression(call) {
        const { ast } = context.sourceCode;
        const [run] = call.arguments;

        if (buildsOnlyWhenMissing(context, call)) {
          context.report({ node: call, messageId: "stale" });
        }
        const handler =
          calledMethod(call) === "catch" && run !== undefined ? bodyOf(context, run) : null;

        if (
          dropsStderr(context, call) ||
          (handler !== null &&
            "params" in handler &&
            asksRemote(context, call.callee) &&
            hidesError(context, handler, handler.params[0]))
        ) {
          context.report({ node: call, messageId: "hidden" });
        }

        if (
          runsColoured(context, call) &&
          !someWithin(
            ast,
            (inner) =>
              inner.type === "CallExpression" &&
              importedCall(context, inner, UTIL) === "stripVTControlCharacters",
          ) &&
          someWithin(ast, (inner) => MATCHERS.has(calledMethod(inner)))
        ) {
          context.report({ node: call, messageId: "coloured" });
        }
      },
    };
  },
});
