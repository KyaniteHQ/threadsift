import { and, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";
import type { z } from "zod";

import { lostOutcome } from "../../../core/kernel/guarded-outcome.ts";
import { parsedJson } from "../../../core/kernel/parsed-json.ts";
import { grokBotChosen } from "../../../core/kernel/provider-saved.ts";
import type {
  AiJob,
  AiKindDeclaration,
  BotOnlyDeclaration,
  KindFace,
  ResultFace,
} from "./ai-kind-types.ts";
import { botAnswering } from "./bot-task-answering.ts";
import { appliedFor } from "./bot-task-apply.ts";

function currentOf<Context>(
  schema: z.ZodType<Context>,
  current: (context: Context) => Readonly<SQLWrapper>,
): KindFace["current"] {
  return (contextText) => {
    const parsed = parsedJson(schema, contextText);

    return parsed === null ? sql`0` : current(parsed);
  };
}

function preparedFor<Context, Result, Basis, Job extends AiJob>(
  declaration: Readonly<AiKindDeclaration<Context, Result, Basis, Job>>,
): KindFace<Job>["prepare"] {
  const { holds, prepare, kind } = declaration;

  return async (ports, job) => {
    const prepared = await prepare(ports, job);

    if (prepared.kind === "settled") return prepared;

    const { context } = prepared;
    const chosen = grokBotChosen();

    return {
      kind: "ask",
      start: {
        kind,
        inputs: prepared.input,
        inputRevision: prepared.inputRevision,
        context: JSON.stringify(context),
        holds: and(holds?.(context), chosen) ?? chosen,
      },
      started: prepared.started,
    };
  };
}

export function botFace<Context, Result, Basis, Job extends AiJob>(
  declaration: Readonly<AiKindDeclaration<Context, Result, Basis, Job>>,
): ResultFace<Job> {
  const { describe, parse } = botAnswering(declaration);

  return {
    prepare: preparedFor(declaration),
    current: currentOf(declaration.context, declaration.current),
    describe,
    parse,
    apply: appliedFor(declaration),
  };
}

export function botOnlyFace<Context, Job extends AiJob>(
  declaration: Readonly<BotOnlyDeclaration<Context, Job>>,
): KindFace<Job> {
  const { context, current, describe, kind, prepare } = declaration;

  return {
    prepare: async (ports, job) => {
      const prepared = await prepare(ports, job);

      if (prepared.kind === "settled") return prepared;

      return {
        kind: "ask",
        start: {
          kind,
          inputs: prepared.input,
          inputRevision: prepared.inputRevision,
          context: JSON.stringify(prepared.context),
        },
      };
    },
    current: currentOf(context, current),
    describe: (contextText) => {
      const parsed = parsedJson(context, contextText);

      return parsed === null ? null : describe(parsed);
    },
    apply: ({ db }, _job, task) => Promise.resolve(lostOutcome(db, { taskId: task.id })),
  };
}
