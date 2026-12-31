import { useCallback, useState } from "react";
import type { ChangeEvent } from "react";

import {
  GROK_BOT_PROVIDER,
  ProviderSchema,
} from "../../../src/core/contract/ai-provider-contract.ts";
import type { Provider } from "../../../src/core/contract/ai-provider-contract.ts";
import type {
  AiSettingsInput,
  ModelList,
} from "../../../src/core/contract/ai-settings-contract.ts";
import { useField } from "../base/use-form.ts";
import type { AiView } from "../data/ai-api.ts";

export const RECOMMENDED = " recommended";

export const CLI_DEFAULT = "";

export const OTHER_MODEL = " other";

function savedOf(settings: AiView["settings"], recommended: boolean) {
  const first = recommended ? RECOMMENDED : CLI_DEFAULT;

  if (settings === null || settings.provider === GROK_BOT_PROVIDER) {
    return { picked: first, effort: "" };
  }

  if (settings.choice === "recommended") return { picked: RECOMMENDED, effort: "" };

  return settings.choice === "custom"
    ? { picked: settings.model ?? CLI_DEFAULT, effort: settings.effort ?? "" }
    : { picked: CLI_DEFAULT, effort: "" };
}

function isTyped(picked: string, listed: ModelList | undefined): boolean {
  return (
    picked !== RECOMMENDED &&
    picked !== CLI_DEFAULT &&
    listed?.models.some(({ id }) => id === picked) !== true
  );
}

function effortsOf(listed: ModelList | undefined, picked: string): ReadonlyArray<string> | null {
  if (listed === undefined || picked === RECOMMENDED) return [];

  if (picked === CLI_DEFAULT) return listed.unset.efforts ?? null;

  if (isTyped(picked, listed)) return listed.typedEfforts ?? null;

  return listed.models.find(({ id }) => id === picked)?.efforts ?? [];
}

function useModelChoice(
  saved: Readonly<ReturnType<typeof savedOf>>,
  listed: ModelList | undefined,
) {
  const [picked, setPicked] = useState(saved.picked);
  const model = useField(isTyped(saved.picked, listed) ? saved.picked : "");
  const effort = useField(saved.effort);
  const { fail, set: setModel, change: typeModel } = model;
  const { value: chosenEffort, set: setEffort } = effort;

  const pick = useCallback(
    (value: string) => {
      fail(null);
      setPicked(value);
      if (effortsOf(listed, value)?.includes(chosenEffort) === false) setEffort("");
    },
    [chosenEffort, fail, listed, setEffort],
  );

  const change = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      fail(null);
      typeModel(event);
    },
    [fail, typeModel],
  );

  const reset = useCallback(
    (next: Readonly<ReturnType<typeof savedOf>>, models: ModelList | undefined) => {
      fail(null);
      setPicked(next.picked);
      setModel(isTyped(next.picked, models) ? next.picked : "");
      setEffort(next.effort);
    },
    [fail, setEffort, setModel],
  );

  return { picked, pick, model: { ...model, change }, effort, reset };
}

export function useAiFields({ settings, providers, recommendations, models, unavailable }: AiView) {
  const offered = settings !== null && providers.includes(settings.provider) ? settings : null;

  const [provider, setProvider] = useState<Provider>(
    () => offered?.provider ?? ProviderSchema.parse(providers[0]),
  );

  const cli = provider === GROK_BOT_PROVIDER ? null : provider;
  const listed = cli === null ? undefined : models[cli];
  const recommendation = cli === null ? undefined : recommendations[cli];

  const { picked, reset, ...choice } = useModelChoice(
    savedOf(offered, recommendation !== undefined),
    listed,
  );

  const changeProvider = useCallback(
    (value: string) => {
      const next = ProviderSchema.parse(value);
      const nextCli = next === GROK_BOT_PROVIDER ? null : next;
      const saved = next === offered?.provider ? offered : null;

      setProvider(next);
      reset(
        savedOf(saved, nextCli !== null && recommendations[nextCli] !== undefined),
        nextCli === null ? undefined : models[nextCli],
      );
    },
    [models, offered, recommendations, reset],
  );

  const fallsBack = picked === RECOMMENDED && recommendation === undefined;

  return {
    provider,
    providers,
    unavailable,
    changeProvider,
    listed,
    recommendation,
    picked,
    fallsBack,
    typed: isTyped(picked, listed),
    efforts: effortsOf(listed, picked),
    ...choice,
  } as const;
}

type Fields = Readonly<ReturnType<typeof useAiFields>>;

export function lacksModel({ provider, typed, model }: Fields): boolean {
  return provider !== GROK_BOT_PROVIDER && typed && model.value.trim() === "";
}

export function settingsInput({ provider, picked, typed, model, effort }: Fields): AiSettingsInput {
  if (provider === GROK_BOT_PROVIDER) return { provider };

  if (picked === RECOMMENDED) return { provider, choice: "recommended" };

  return picked === CLI_DEFAULT && effort.value.trim() === ""
    ? { provider, choice: "cli-defaults" }
    : { provider, choice: "custom", model: typed ? model.value : picked, effort: effort.value };
}
