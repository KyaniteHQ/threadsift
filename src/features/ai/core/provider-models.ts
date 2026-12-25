import type {
  CliUnavailableReason,
  ModelList,
  ModelListRequest,
  ModelOption,
} from "../../../core/contract/ai-settings-contract.ts";
import {
  AI_MODEL_MAX,
  PROVIDERS,
  hasKind,
  withoutTrailingSlashes,
} from "../../../core/contract/provider-families.ts";
import type { HttpProvider } from "../../../core/contract/provider-families.ts";
import type { SettingsPorts } from "../../../core/kernel/ports.ts";
import { loadSavedKey } from "./ai-load.ts";
import { allowsUrl, providersOf, runnerFor, unavailableFor } from "./ai-run.ts";
import { fetchModels, unlisted } from "./provider-model-fetch.ts";
import { LISTINGS } from "./provider-model-pages.ts";

const WORKERS_AI_MODELS = [
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
  "@cf/meta/llama-3-8b-instruct",
  "@cf/meta/llama-3.1-8b-instruct",
  "@hf/nousresearch/hermes-2-pro-mistral-7b",
  "@hf/thebloke/deepseek-coder-6.7b-instruct-awq",
  "@cf/deepseek-ai/deepseek-r1-distill-qwen-32b",
].map((id) => ({ id }));

type ModelListAnswer =
  | ModelList
  | { readonly kind: "not-offered" }
  | { readonly kind: "cli-unavailable"; readonly reason: CliUnavailableReason };

const NOT_OFFERED = { kind: "not-offered" } as const;

const BY_LABEL = new Intl.Collator("en", { sensitivity: "base", numeric: true });

function listedFromProvider(models: ReadonlyArray<ModelOption>): ModelList {
  const unique = [...new Map(models.map((model) => [model.id, model])).values()].filter(
    ({ id }) => id !== "" && id.trim() === id && id.length <= AI_MODEL_MAX,
  );

  if (unique.length === 0) return unlisted("empty");

  return {
    kind: "listed",
    source: "provider",
    models: unique.toSorted((a, b) => BY_LABEL.compare(a.label ?? a.id, b.label ?? b.id)),
  };
}

async function listedOverHttp(
  ports: SettingsPorts,
  input: Readonly<ModelListRequest> & { readonly provider: HttpProvider },
  signal: AbortSignal,
): Promise<ModelList> {
  const { provider } = input;
  const target = "baseUrl" in input ? input.baseUrl : PROVIDERS[provider].url;

  if (target === null) return unlisted("no-list");

  const base = withoutTrailingSlashes(target);

  if (!allowsUrl(ports.ai, base)) return unlisted("refused");

  const key = input.key ?? (await loadSavedKey(ports, { provider, baseUrl: base }));

  if (key === undefined && !LISTINGS[provider].listsWithoutKey) return unlisted("key-needed");

  const models = await fetchModels({ request: ports.ai.request, provider, base, key, signal });

  return "kind" in models ? models : listedFromProvider(models);
}

function listedLocally(ports: SettingsPorts, input: Readonly<ModelListRequest>): ModelListAnswer {
  if (hasKind("binding", input)) {
    return { kind: "listed", source: "fixed", models: WORKERS_AI_MODELS };
  }

  if (!hasKind("cli", input)) return NOT_OFFERED;

  const runner = runnerFor(ports.ai, input.provider);

  if (runner === undefined) return NOT_OFFERED;

  if (runner.models.length === 0) return unlisted("empty");

  const { models, listSource: source, unset, typedEfforts } = runner;

  return {
    kind: "listed",
    source,
    models,
    unset,
    ...(typedEfforts === undefined ? null : { typedEfforts }),
  };
}

export function listModels(
  ports: SettingsPorts,
  input: Readonly<ModelListRequest>,
  signal: AbortSignal,
): Promise<ModelListAnswer> {
  if (!providersOf(ports.ai).includes(input.provider)) {
    const unavailable = unavailableFor(ports.ai, input.provider);

    return Promise.resolve(
      unavailable === undefined
        ? NOT_OFFERED
        : { kind: "cli-unavailable", reason: unavailable.reason },
    );
  }

  return hasKind("http", input)
    ? listedOverHttp(ports, input, signal)
    : Promise.resolve(listedLocally(ports, input));
}
