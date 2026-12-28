import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";
import { z } from "zod";

import {
  caughtBy,
  isTrusted,
  repositoryPath,
  resolved,
  undeclaredNames,
} from "../shared/bindings.ts";
import type { Trusted } from "../shared/bindings.ts";
import { canThrowAfter, catchesAround, finalizerAround } from "../shared/catch-paths.ts";
import {
  doesFileWork,
  rejectsWhenCalled,
  statementFails,
  unguarded,
} from "../shared/failing-calls.ts";
import type { Calls } from "../shared/failing-calls.ts";
import { calledMethod, keyOf, propertyOf } from "../shared/tree.ts";

const OptionsSchema = z.object({
  cannotThrow: z.record(z.string(), z.array(z.string())).default({}),
  finalizers: z.boolean().default(true),
  helpers: z.boolean().default(false),
});

interface Found {
  trusted: Trusted;
  finalizers: boolean;
  helpers: boolean;
  readonly awaits: Map<ESTree.CatchClause, Array<ESTree.Node>>;
  readonly throws: Map<ESTree.CatchClause, Array<ESTree.ThrowStatement>>;
  readonly reported: Set<ESTree.Node>;
}

type Message = "awaitBeforeRethrow" | "awaitInFinally" | "callBeforeRethrow" | "callInFinally";

function awaitedCallee(awaited: ESTree.Node): ESTree.IdentifierReference | null {
  if (awaited.type !== "AwaitExpression") return null;

  const { argument } = awaited;

  return argument.type === "CallExpression" && argument.callee.type === "Identifier"
    ? argument.callee
    : null;
}

function startOver(found: Found, options: ReadonlyArray<unknown>): void {
  const parsed = OptionsSchema.parse(options[0] ?? {});

  found.awaits.clear();
  found.throws.clear();
  found.reported.clear();
  found.finalizers = parsed.finalizers;
  found.helpers = parsed.helpers;
  found.trusted = new Map(
    Object.entries(parsed.cannotThrow).map(([module, names]) => [module, new Set(names)]),
  );
}

function report(context: Context, found: Found, node: ESTree.Node, messageId: Message): void {
  if (found.reported.has(node)) return;

  found.reported.add(node);
  context.report({ node, messageId });
}

function noteAwait(context: Context, found: Found, awaited: ESTree.Node): void {
  const callee = awaitedCallee(awaited);

  if (callee !== null && isTrusted(context, found.trusted, callee)) return;

  if (found.finalizers && finalizerAround(awaited)) {
    report(context, found, awaited, "awaitInFinally");
  }

  for (const { clause, guarded } of catchesAround(awaited)) {
    if (!guarded) found.awaits.set(clause, [...(found.awaits.get(clause) ?? []), awaited]);
  }
}

function callsOf(context: Context, found: Found): Calls {
  return { context, trusted: found.trusted, helpers: found.helpers };
}

function noteCall(context: Context, found: Found, statement: ESTree.ExpressionStatement): void {
  const { expression } = statement;

  if (
    found.helpers &&
    found.finalizers &&
    finalizerAround(statement) &&
    worksOnFiles(context, expression)
  ) {
    report(context, found, statement, "callInFinally");
  }

  if (!statementFails(callsOf(context, found), expression)) return;

  for (const { clause, guarded } of catchesAround(statement)) {
    if (!guarded) found.awaits.set(clause, [...(found.awaits.get(clause) ?? []), statement]);
  }
}

function worksOnFiles(context: Context, expression: ESTree.Node): boolean {
  if (expression.type === "UnaryExpression") return worksOnFiles(context, expression.argument);
  if (expression.type === "ChainExpression") return worksOnFiles(context, expression.expression);

  return expression.type === "CallExpression" && doesFileWork(context, expression);
}

function rethrownValue(thrown: ESTree.Expression): ESTree.Expression {
  if (thrown.type !== "NewExpression" && thrown.type !== "CallExpression") return thrown;

  const cause = thrown.arguments
    .flatMap((each) => (each.type === "ObjectExpression" ? each.properties : []))
    .find((each) => keyOf(each) === "cause");

  return cause?.type === "Property" ? cause.value : thrown;
}

function rethrownAt(handler: ESTree.ArrowFunctionExpression | ESTree.Function): number {
  const [first] = handler.params;
  const body = handler.body?.type === "BlockStatement" ? handler.body.body : [];

  return body.findIndex((statement) => {
    if (first?.type !== "Identifier" || statement.type !== "ThrowStatement") return false;

    const thrown = rethrownValue(statement.argument);

    return thrown.type === "Identifier" && thrown.name === first.name;
  });
}

function noteRejection(context: Context, found: Found, node: ESTree.Node): void {
  const handler = resolved(context, node);

  if (
    (handler.type !== "ArrowFunctionExpression" &&
      handler.type !== "FunctionExpression" &&
      handler.type !== "FunctionDeclaration") ||
    handler.body?.type !== "BlockStatement"
  ) {
    return;
  }

  for (const statement of handler.body.body.slice(0, Math.max(0, rethrownAt(handler)))) {
    const awaits = unguarded(statement, (inner) => inner.type === "AwaitExpression");
    const fails = unguarded(statement, (inner) =>
      inner.type === "ExpressionStatement"
        ? statementFails(callsOf(context, found), inner.expression)
        : inner.type === "CallExpression" && doesFileWork(context, inner),
    );

    if (awaits || fails) {
      report(context, found, statement, awaits ? "awaitBeforeRethrow" : "callBeforeRethrow");
    }
  }
}

function noteChain(context: Context, found: Found, call: ESTree.CallExpression): void {
  if (!found.helpers || propertyOf(call.callee) === null) return;

  const method = calledMethod(call);
  const [first, second] = call.arguments;
  const rejection = method === "catch" ? first : method === "then" ? second : undefined;

  if (rejection !== undefined) noteRejection(context, found, rejection);

  if (
    found.finalizers &&
    method === "finally" &&
    rejectsWhenCalled(callsOf(context, found), first)
  ) {
    report(context, found, call, "callInFinally");
  }
}

function checkClause(context: Context, found: Found, clause: ESTree.CatchClause): void {
  const thrown = found.throws.get(clause) ?? [];

  for (const awaited of found.awaits.get(clause) ?? []) {
    if (thrown.some((each) => canThrowAfter(awaited, each, clause))) {
      report(
        context,
        found,
        awaited,
        awaited.type === "ExpressionStatement" ? "callBeforeRethrow" : "awaitBeforeRethrow",
      );
    }
  }
}

function checkStale(context: Context, found: Found, program: ESTree.Program): void {
  const names = found.trusted.get(repositoryPath(context.filename));

  for (const name of undeclaredNames(program, names)) {
    context.report({ node: program, messageId: "staleCannotThrow", data: { name } });
  }
}

export const noAwaitBeforeRethrowRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse an await that runs before a catch block throws the caught error, and an await in a finally block: a failing await replaces the error the caller needs.",
    },
    messages: {
      awaitBeforeRethrow:
        "This await can run before the catch block throws the caught error, so a failure here replaces that error. Run the cleanup through bestEffort or readOrAssume (src/core/kernel/failure-log.ts), or put it in its own try with a catch.",
      awaitInFinally:
        "This await runs in a finally block, so a failure here replaces the error that ended the try block. Run the body and the cleanup through withCleanup (src/core/kernel/failure-log.ts), or the cleanup through bestEffort.",
      callBeforeRethrow:
        "This call runs before the catch block throws the caught error, so a failure here replaces that error. Put the cleanup in a function with its own try, whose catch reports the failure.",
      callInFinally:
        "This cleanup runs after the body whether it failed or not, so when the cleanup fails its error replaces the one that ended the body. Give the cleanup its own try, whose catch reports the failure.",
      staleCannotThrow:
        "oxlint.config.ts lists {{name}} as a function of this module that cannot throw, and the module declares no such function.",
    },
    schema: [z.toJSONSchema(OptionsSchema, { target: "draft-4", io: "input" })],
  },
  createOnce(context) {
    const found: Found = {
      trusted: new Map(),
      finalizers: true,
      helpers: false,
      awaits: new Map(),
      throws: new Map(),
      reported: new Set(),
    };

    return {
      before() {
        startOver(found, context.options);
      },
      Program(program) {
        checkStale(context, found, program);
      },
      AwaitExpression(awaited) {
        noteAwait(context, found, awaited);
      },
      ExpressionStatement(statement) {
        noteCall(context, found, statement);
      },
      CallExpression(call) {
        noteChain(context, found, call);
      },
      ForOfStatement(loop) {
        if (loop.await) noteAwait(context, found, loop);
      },
      VariableDeclaration(declaration) {
        if (declaration.kind === "await using") noteAwait(context, found, declaration);
      },
      ThrowStatement(thrown) {
        const clause = caughtBy(context, rethrownValue(thrown.argument));

        if (clause !== null) {
          found.throws.set(clause, [...(found.throws.get(clause) ?? []), thrown]);
        }
      },
      "CatchClause:exit"(clause) {
        checkClause(context, found, clause);
      },
    };
  },
});
