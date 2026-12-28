import { and, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";
import type { z } from "zod";

import { parsedJson } from "../../../core/kernel/parsed-json.ts";
import { grokBotChosen } from "../../../core/kernel/provider-saved.ts";
import type {
  AiJob,
  AiKindDeclaration,
  BotAsk,
  BotOnlyDeclaration,
  KindFace,
  ResultFace,
} from "./ai-kind-types.ts";
import { botAnswering } from "./bot-task-answering.ts";
import { appliedFor } from "./bot-task-apply.ts";
import type { BotTaskStart } from "./bot-task-start.ts";
import { lostOutcome } from "./guarded-outcome.ts";

function currentOf<Context>(
  schema: z.ZodType<Context>,
  current: (context: Context) => Readonly<SQLWrapper>,
): KindFace["current"] {
  return (contextText) => {
    const parsed = parsedJson(schema, contextText);

    return parsed === null ? sql`0` : current(parsed);
  };
}

function startOf<Context>(
  kind: string,
  { context, input, inputRevision }: Readonly<BotAsk<Context>>,
): Omit<BotTaskStart, "holds"> {
  return { kind, inputs: input, inputRevision, context: JSON.stringify(context) };
}

function preparedFor<Context, Result, Basis, Job extends AiJob>(
  declaration: Readonly<AiKindDeclaration<Context, Result, Basis, Job>>,
): KindFace<Job>["prepare"] {
  const { holds, prepare, kind } = declaration;

  return async (ports, job) => {
    const prepared = await prepare(ports, job);

    if (prepared.kind === "settled") return prepared;

    const chosen = grokBotChosen();

    return {
      kind: "ask",
      start: {
        ...startOf(kind, prepared),
        holds: and(holds(prepared.context), chosen) ?? chosen,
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
  const { context, current, describe, holds, kind, prepare } = declaration;

  return {
    prepare: async (ports, job) => {
      const prepared = await prepare(ports, job);

      if (prepared.kind === "settled") return prepared;

      return {
        kind: "ask",
        start: { ...startOf(kind, prepared), holds: holds(prepared.context) },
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
