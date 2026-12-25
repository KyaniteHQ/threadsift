import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import {
  APICallError,
  InvalidArgumentError,
  JSONParseError,
  TypeValidationError,
} from "@ai-sdk/provider";
import type { LanguageModelV4 } from "@ai-sdk/provider";
import { safeParseJSON, zodSchema } from "@ai-sdk/provider-utils";
import { createXai } from "@ai-sdk/xai";

import { apiRefusal, refusedAi, rejectsKeyWith400 } from "../../../core/contract/ai-contract.ts";
import type { AiExecution, HttpAiConnection } from "../../../core/contract/ai-contract.ts";
import { AiRedirected } from "../../../core/contract/ai-url.ts";
import type { RunnerTask } from "../../../core/kernel/ai-runtime.ts";
import type { Fetch } from "../../../core/kernel/network.ts";
import { retryAfterMs } from "../../../core/kernel/retry-after.ts";
import { aiTransport } from "./ai-transport.ts";

type ModelAnswer = Awaited<ReturnType<LanguageModelV4["doGenerate"]>>;

const ANTHROPIC_THINKING_TOKENS = 16_000;

const ZERO_OPENROUTER_PRICE = {
  provider: {
    max_price: { prompt: "0", completion: "0", request: "0", image: "0", audio: "0" },
  },
};

function openRouterOptions(effort: string | undefined, zeroPrice: boolean) {
  if (effort === undefined) return zeroPrice ? { openrouter: ZERO_OPENROUTER_PRICE } : {};

  const reasoning = { effort };

  return { openrouter: zeroPrice ? { ...ZERO_OPENROUTER_PRICE, reasoning } : { reasoning } };
}

function providerOptions(
  { provider, effort }: Readonly<HttpAiConnection>,
  zeroOpenRouterPrice: boolean,
) {
  switch (provider) {
    case "anthropic":
      return effort === undefined ? {} : { anthropic: { effort } };
    case "xai":
      return effort === undefined ? {} : { xai: { reasoningEffort: effort } };
    case "openrouter":
      return openRouterOptions(effort, zeroOpenRouterPrice);
    case "openai":
    case "openai-compatible":
      return {};
    default: {
      const exhaustive: never = provider;

      return exhaustive;
    }
  }
}

function outputLimit({ provider }: Readonly<HttpAiConnection>, answerTokens: number): number {
  return provider === "anthropic" ? answerTokens + ANTHROPIC_THINKING_TOKENS : answerTokens;
}

function languageModel(config: Readonly<HttpAiConnection>, request: Fetch): LanguageModelV4 {
  const settings = { baseURL: config.baseUrl, apiKey: config.key, fetch: aiTransport(request) };

  switch (config.provider) {
    case "anthropic":
      return createAnthropic(settings).languageModel(config.model);
    case "openai":
      return createOpenAI(settings).responses(config.model);
    case "xai":
      return createXai(settings).responses(config.model);
    case "openrouter":
    case "openai-compatible":
      return createOpenAICompatible({
        ...settings,
        name: config.provider,
        supportsStructuredOutputs: true,
      })(config.model);
    default: {
      const exhaustive: never = config.provider;

      return exhaustive;
    }
  }
}

function textOf({ structuredOutputText, content }: Readonly<ModelAnswer>): string {
  return (
    structuredOutputText ?? content.map((part) => (part.type === "text" ? part.text : "")).join("")
  );
}

export async function runHttp<Result>(
  request: Fetch,
  task: RunnerTask<Result, "http">,
  signal: AbortSignal,
  zeroOpenRouterPrice: boolean,
): Promise<AiExecution<Result>> {
  const { config } = task;

  try {
    const schema = zodSchema(task.schema);

    const answer = await languageModel(config, request).doGenerate({
      prompt: [
        { role: "system", content: task.instructions },
        { role: "user", content: [{ type: "text", text: task.input }] },
      ],
      responseFormat: { type: "json", schema: await schema.jsonSchema },
      maxOutputTokens: outputLimit(config, task.maxOutputTokens),
      providerOptions: providerOptions(config, zeroOpenRouterPrice),
      abortSignal: signal,
    });

    const unusable = unusableFinish(answer.finishReason.unified);

    if (unusable !== null) return unusable;

    const parsed = await safeParseJSON({ text: textOf(answer), schema });

    if (!parsed.success) return refusedAi("no-json");

    return {
      kind: "done",
      result: parsed.value,
      answeredBy: [answer.response?.modelId ?? config.model],
    };
  } catch (error) {
    if (signal.aborted) return refusedAi("timeout");

    return executionRefusal(error, config);
  }
}

const EFFORT_PARAMETER = /(?:output_config\.|reasoning\.|reasoning_)effort|["'`]effort["'`]/iu;

function refusesEffort(cause: unknown, effort: string | undefined): boolean {
  if (effort === undefined) return false;

  if (InvalidArgumentError.isInstance(cause)) {
    return "argument" in cause && cause.argument === "providerOptions";
  }

  return (
    APICallError.isInstance(cause) &&
    (cause.statusCode === 400 || cause.statusCode === 422) &&
    EFFORT_PARAMETER.test(cause.message)
  );
}

function executionRefusal(cause: unknown, { provider, effort }: Readonly<HttpAiConnection>) {
  if (
    cause instanceof AiRedirected ||
    (APICallError.isInstance(cause) && cause.cause instanceof AiRedirected)
  ) {
    return refusedAi("redirected");
  }

  if (
    APICallError.isInstance(cause) &&
    rejectsKeyWith400(provider, cause.statusCode, cause.message)
  ) {
    return refusedAi("wrong-key", cause.statusCode);
  }

  if (refusesEffort(cause, effort)) {
    return refusedAi("invalid-effort", APICallError.isInstance(cause) ? cause.statusCode : null);
  }

  if (APICallError.isInstance(cause) && cause.statusCode !== undefined && cause.statusCode >= 400) {
    return {
      ...apiRefusal(cause.statusCode),
      ...retryAfterOf(cause.responseHeaders?.["retry-after"]),
    };
  }

  const parseError = APICallError.isInstance(cause) ? cause.cause : cause;

  if (JSONParseError.isInstance(parseError) || TypeValidationError.isInstance(parseError)) {
    return refusedAi("no-json", APICallError.isInstance(cause) ? (cause.statusCode ?? null) : null);
  }

  return APICallError.isInstance(cause) ? apiRefusal(cause.statusCode) : refusedAi("unreachable");
}

function retryAfterOf(header: string | undefined) {
  const now = Date.now();
  const wait = retryAfterMs(header ?? null, now);

  return wait === null ? {} : { retryAt: now + wait };
}

function unusableFinish(finishReason: ModelAnswer["finishReason"]["unified"]) {
  if (finishReason === "content-filter") return refusedAi("declined");

  if (finishReason === "tool-calls") return refusedAi("no-json");

  return finishReason === "length" ? refusedAi("cut-off") : null;
}
