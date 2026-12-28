import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";
import { z } from "zod";

import {
  caughtBy,
  importedFrom,
  isTrusted,
  repositoryPath,
  undeclaredNames,
} from "../shared/bindings.ts";
import type { Trusted } from "../shared/bindings.ts";
import { canThrowAfter, catchesAround, finalizerAround } from "../shared/catch-paths.ts";
import { calledMethod } from "../shared/tree.ts";

const OptionsSchema = z.object({
  cannotThrow: z.record(z.string(), z.array(z.string())).default({}),
  finalizers: z.boolean().default(true),
});

const FILE_MODULES: ReadonlySet<string> = new Set(["node:child_process", "node:fs"]);

const IN_MEMORY: ReadonlySet<string> = new Set([
  "abort",
  "add",
  "clear",
  "delete",
  "error",
  "off",
  "push",
  "removeEventListener",
  "set",
  "warn",
]);

interface Found {
  trusted: Trusted;
  finalizers: boolean;
  readonly awaits: Map<ESTree.CatchClause, Array<ESTree.Node>>;
  readonly throws: Map<ESTree.CatchClause, Array<ESTree.ThrowStatement>>;
  readonly reported: Set<ESTree.Node>;
}

type Message = "awaitBeforeRethrow" | "awaitInFinally" | "callBeforeRethrow";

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

function mayThrow(context: Context, expression: ESTree.Node): boolean {
  if (expression.type === "UnaryExpression") return mayThrow(context, expression.argument);

  if (expression.type !== "CallExpression") return false;

  const method = calledMethod(expression);

  return (
    (method !== null && !IN_MEMORY.has(method)) ||
    importedFrom(context, expression.callee, FILE_MODULES)?.endsWith("Sync") === true
  );
}

function noteCall(context: Context, found: Found, statement: ESTree.ExpressionStatement): void {
  if (!mayThrow(context, statement.expression)) return;

  for (const { clause, guarded } of catchesAround(statement)) {
    if (!guarded) found.awaits.set(clause, [...(found.awaits.get(clause) ?? []), statement]);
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
      staleCannotThrow:
        "oxlint.config.ts lists {{name}} as a function of this module that cannot throw, and the module declares no such function.",
    },
    schema: [z.toJSONSchema(OptionsSchema, { target: "draft-4", io: "input" })],
  },
  createOnce(context) {
    const found: Found = {
      trusted: new Map(),
      finalizers: true,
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
      ForOfStatement(loop) {
        if (loop.await) noteAwait(context, found, loop);
      },
      VariableDeclaration(declaration) {
        if (declaration.kind === "await using") noteAwait(context, found, declaration);
      },
      ThrowStatement(thrown) {
        const clause = caughtBy(context, thrown.argument);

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
