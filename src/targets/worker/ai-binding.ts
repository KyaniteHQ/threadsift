import { z } from "zod";

import { refusedAi } from "../../core/contract/ai-contract.ts";
import type { AiExecution } from "../../core/contract/ai-contract.ts";
import { parseJsonText } from "../../core/contract/json-text.ts";
import type { RunnerTask } from "../../core/kernel/ai-runtime.ts";
import { logFailure, loggable } from "../../core/kernel/failure-log.ts";

type Json =
  | string
  | number
  | boolean
  | null
  | ReadonlyArray<Json>
  | { readonly [key: string]: Json };

interface BindingRequest {
  readonly messages: ReadonlyArray<Readonly<{ role: "system" | "user"; content: string }>>;
  readonly stream: false;
  readonly max_tokens: number;
  readonly response_format: Readonly<{ type: "json_schema"; json_schema: Json }>;
}

export interface AiBinding {
  readonly run: (
    model: string,
    inputs: BindingRequest,
    options: Readonly<{ signal: AbortSignal }>,
  ) => Promise<Json>;
}

const INCOMPLETE_JSON = Symbol("incomplete-json");

function unfinishedJson(text: string): boolean {
  const closers: Array<string> = [];
  let quoted = false;
  let escaped = false;
  if (!/^\s*[[{"]/u.test(text)) return false;
  for (const char of text) {
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === "{") closers.push("}");
    else if (char === "[") closers.push("]");
    else if ((char === "}" || char === "]") && closers.pop() !== char) return false;
  }

  return quoted || closers.length > 0;
}

function parsedOrText(text: string) {
  const parsed = parseJsonText(z.json(), text);

  if (parsed?.success === true) return parsed.data;

  return unfinishedJson(text) ? INCOMPLETE_JSON : text;
}

const AnswerSchema = z.object({
  response: z.union([z.string().transform(parsedOrText), z.json()]).optional(),
  finish_reason: z.string().nullish(),
  usage: z.object({ completion_tokens: z.number().optional() }).nullish(),
});

const UPSTREAM_CODE = /^(?<code>\d{4}): /u;

const REFUSALS = new Map<
  string,
  "model-not-found" | "timeout" | "provider-busy" | "provider-unavailable"
>([
  ["5007", "model-not-found"],
  ["3042", "model-not-found"],
  ["3007", "timeout"],
  ["3008", "timeout"],
  ["3040", "provider-busy"],
  ["3036", "provider-unavailable"],
]);

function refusalOf(cause: unknown) {
  const message = cause instanceof Error ? cause.message : "";
  const code = UPSTREAM_CODE.exec(message)?.groups?.["code"] ?? "";
  const refusal = REFUSALS.get(code);

  if (refusal === undefined) {
    logFailure("ai-binding-unmapped", { code: code === "" ? "none" : loggable(code) }, cause);
  }

  return refusedAi(refusal ?? "unreachable");
}

async function runBinding<Result>(
  binding: AiBinding,
  task: RunnerTask<Result, "binding">,
  signal: AbortSignal,
): Promise<AiExecution<Result>> {
  try {
    const answer = AnswerSchema.safeParse(
      await binding.run(
        task.config.model,
        {
          messages: [
            { role: "system", content: task.instructions },
            { role: "user", content: task.input },
          ],
          stream: false,
          max_tokens: task.maxOutputTokens,
          response_format: {
            type: "json_schema",
            json_schema: z.json().parse(z.toJSONSchema(task.schema)),
          },
        },
        { signal },
      ),
    );

    if (!answer.success) return refusedAi("no-json");
    const { response, finish_reason, usage } = answer.data;
    if (finish_reason === "length") return refusedAi("cut-off");

    const result = task.schema.safeParse(response);
    if (result.success) return { kind: "done", result: result.data };

    const tokens = usage?.completion_tokens;
    const atLimit =
      tokens === undefined ? response === INCOMPLETE_JSON : tokens >= task.maxOutputTokens;

    return refusedAi((finish_reason ?? "") === "" && atLimit ? "cut-off" : "no-json");
  } catch (error) {
    if (signal.aborted) return refusedAi("timeout");

    return refusalOf(error);
  }
}

export function bindingRunner(binding: AiBinding) {
  return <Result>(task: RunnerTask<Result, "binding">, signal: AbortSignal) =>
    runBinding(binding, task, signal);
}
