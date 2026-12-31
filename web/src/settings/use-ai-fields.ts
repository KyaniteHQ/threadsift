import { useCallback, useState } from "react";
import type { ChangeEvent } from "react";

import {
  CliChoiceSchema,
  GROK_BOT_PROVIDER,
  ProviderSchema,
} from "../../../src/core/contract/provider-families.ts";
import type { CliChoice, Provider } from "../../../src/core/contract/provider-families.ts";
import { useField } from "../base/use-form.ts";
import type { FieldState } from "../base/use-form.ts";
import type { AiView } from "../data/ai-api.ts";
import { savedOf } from "./saved-ai-fields.ts";

export const ANOTHER_MODEL = " another";

function useCliChoice(
  savedChoice: CliChoice | undefined,
  provider: Provider,
  recommendations: Readonly<AiView["recommendations"]>,
  clearError: () => void,
) {
  const [choice, setChoice] = useState(savedChoice);
  const recommendation = provider === GROK_BOT_PROVIDER ? undefined : recommendations[provider];
  const preference = choice ?? (recommendation === undefined ? "cli-defaults" : "recommended");
  const fallsBack = preference === "recommended" && recommendation === undefined;
  const cliChoice = fallsBack ? "cli-defaults" : preference;

  const changeCliChoice = useCallback(
    (event: ChangeEvent<HTMLSelectElement>) => {
      clearError();
      setChoice(CliChoiceSchema.parse(event.target.value));
    },
    [clearError],
  );

  return {
    choice,
    preference,
    cliChoice,
    fallsBack,
    recommendation,
    setChoice,
    changeCliChoice,
  } as const;
}

function useClearing(field: FieldState, clear: () => void): FieldState {
  const { change } = field;

  const changed = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      clear();
      change(event);
    },
    [clear, change],
  );

  return { ...field, change: changed };
}

function useModelFields(savedModel: string, savedEffort: string) {
  const modelField = useField(savedModel);
  const effortField = useField(savedEffort);
  const [modelTyped, setModelTyped] = useState(false);
  const { fail, set: setModel } = modelField;
  const { set: setEffort } = effortField;

  const clearError = useCallback(() => {
    fail(null);
  }, [fail]);

  const typing = useCallback(() => {
    clearError();
    setModelTyped(true);
  }, [clearError]);

  const changeModel = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const { value } = event.target;
      const another = value === ANOTHER_MODEL;

      clearError();
      setModelTyped(another);
      if (!another) setModel(value);
    },
    [clearError, setModel],
  );

  const reset = useCallback(
    (model: string, effort: string) => {
      clearError();
      setModel(model);
      setEffort(effort);
      setModelTyped(false);
    },
    [clearError, setModel, setEffort],
  );

  return {
    model: useClearing(modelField, typing),
    effort: useClearing(effortField, clearError),
    modelTyped,
    changeModel,
    clearError,
    reset,
  };
}

export function useAiFields({ settings, providers, recommendations, models, unavailable }: AiView) {
  const offered = settings !== null && providers.includes(settings.provider) ? settings : null;
  const saved = savedOf(offered);

  const [provider, setProvider] = useState<Provider>(
    () => offered?.provider ?? ProviderSchema.parse(providers[0]),
  );

  const { clearError, reset, ...fields } = useModelFields(saved.model, saved.effort);
  const { choice, setChoice, ...cli } = useCliChoice(
    saved.choice,
    provider,
    recommendations,
    clearError,
  );

  const [seen, setSeen] = useState(offered);

  if (JSON.stringify(offered) !== JSON.stringify(seen)) {
    const before = savedOf(seen);
    const untouched =
      provider === (seen?.provider ?? providers[0]) &&
      !fields.modelTyped &&
      fields.model.value === before.model &&
      fields.effort.value === before.effort &&
      choice === before.choice;

    setSeen(offered);

    if (untouched) {
      if (offered !== null) setProvider(offered.provider);
      reset(saved.model, saved.effort);
      setChoice(saved.choice);
    }
  }

  const changeProvider = useCallback(
    (event: ChangeEvent<HTMLSelectElement>) => {
      const next = ProviderSchema.parse(event.target.value);
      const fresh = savedOf(next === offered?.provider ? offered : null);

      setProvider(next);
      reset(fresh.model, fresh.effort);
      setChoice(fresh.choice);
    },
    [offered, setProvider, reset, setChoice],
  );

  return { provider, providers, unavailable, ...cli, ...fields, models, changeProvider } as const;
}
