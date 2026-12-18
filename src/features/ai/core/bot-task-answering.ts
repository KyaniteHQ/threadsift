import { z } from "zod";

import type { AiTaskDefinition } from "../../../core/contract/ai-contract.ts";
import { reasonsOf } from "../../../core/contract/zod-reasons.ts";
import { parsedJson } from "../../../core/kernel/parsed-json.ts";

export interface BotResult {
  readonly result: unknown;
}

export interface BotInstructions {
  readonly instructions: string;
  readonly schema: z.core.JSONSchema.BaseSchema;
}

type BotAnswer =
  | { readonly kind: "valid"; readonly normalized: string }
  | { readonly kind: "invalid"; readonly reasons: string };

export interface BotAnswering {
  readonly describe: (context: string) => BotInstructions | null;
  readonly parse: (context: string, body: Readonly<BotResult>) => BotAnswer;
}

interface AnsweringParts<Context, Result> {
  readonly context: z.ZodType<Context>;
  readonly task: (context: Context) => AiTaskDefinition<Result>;
}

function instructionsOf<Result>({
  instructions,
  schema,
}: Readonly<AiTaskDefinition<Result>>): BotInstructions {
  return { instructions, schema: z.toJSONSchema(schema, { io: "output" }) };
}

function resultOf<Result>(
  { schema }: Readonly<AiTaskDefinition<Result>>,
  { result }: Readonly<BotResult>,
):
  | { readonly kind: "valid"; readonly normalized: string; readonly result: Result }
  | Extract<BotAnswer, { readonly kind: "invalid" }> {
  const parsed = schema.safeParse(result);

  return parsed.success
    ? { kind: "valid", normalized: JSON.stringify(parsed.data), result: parsed.data }
    : { kind: "invalid", reasons: reasonsOf(parsed.error) };
}

export function answerOf<Context, Result>(
  { context, task }: Readonly<AnsweringParts<Context, Result>>,
  contextText: string,
  body: Readonly<BotResult>,
):
  | {
      readonly kind: "valid";
      readonly normalized: string;
      readonly context: Context;
      readonly result: Result;
    }
  | Extract<BotAnswer, { readonly kind: "invalid" }> {
  const parsedContext = parsedJson(context, contextText);

  if (parsedContext === null) return { kind: "invalid", reasons: "context: unreadable" };

  const answer = resultOf(task(parsedContext), body);

  return answer.kind === "valid" ? { ...answer, context: parsedContext } : answer;
}

function normalized(answer: ReturnType<typeof resultOf>): BotAnswer {
  return answer.kind === "valid" ? { kind: "valid", normalized: answer.normalized } : answer;
}

export function taskAnswering<Result>(task: Readonly<AiTaskDefinition<Result>>): BotAnswering {
  return {
    describe: () => instructionsOf(task),
    parse: (_context, body) => normalized(resultOf(task, body)),
  };
}

export function botAnswering<Context, Result>(
  parts: Readonly<AnsweringParts<Context, Result>>,
): BotAnswering {
  const { context, task } = parts;

  return {
    describe: (contextText) => {
      const parsed = parsedJson(context, contextText);

      return parsed === null ? null : instructionsOf(task(parsed));
    },
    parse: (contextText, body) => normalized(answerOf(parts, contextText, body)),
  };
}
