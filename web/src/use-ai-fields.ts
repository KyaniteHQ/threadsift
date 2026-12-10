import { useCallback, useState } from "react";
import type { ChangeEvent } from "react";

import {
  PROVIDERS,
  ProviderSchema,
  CliChoiceSchema,
  isCliProvider,
} from "../../src/core/contract/provider-families.ts";
import type { CliChoice, Provider } from "../../src/core/contract/provider-families.ts";
import type { AiView } from "./ai-api.ts";
import { useField } from "./use-form.ts";
import type { FieldState } from "./use-form.ts";
import { listIdOf, useModelList } from "./use-model-list.ts";

export const ANOTHER_MODEL = " another";

function useCliChoice(
  savedChoice: CliChoice | undefined,
  provider: Provider,
  recommendations: Readonly<AiView["recommendations"]>,
  clearError: () => void,
) {
  const [choice, setChoice] = useState(savedChoice);
  const recommendation = isCliProvider(provider) ? recommendations[provider] : undefined;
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

  return { preference, cliChoice, fallsBack, recommendation, setChoice, changeCliChoice } as const;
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

function useModelFields(provider: Provider, savedModel: string, savedEffort: string) {
  const modelField = useField(null, savedModel);
  const effortField = useField(null, savedEffort);
  const [modelTyped, setModelTyped] = useState(false);
  const { fail, set: setModel } = modelField;
  const { set: setEffort } = effortField;

  const clearError = useCallback(() => {
    fail(null);
  }, [fail]);

  const typing = useCallback(() => {
    fail(null);
    setModelTyped(true);
    if (!isCliProvider(provider)) setEffort("");
  }, [fail, provider, setEffort]);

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

  const changeEffort = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      clearError();
      setEffort(event.target.value);
    },
    [clearError, setEffort],
  );

  return {
    model: useClearing(modelField, typing),
    effort: useClearing(effortField, clearError),
    modelTyped,
    setModelTyped,
    changeModel,
    changeEffort,
    clearError,
  };
}

interface BoundKey {
  readonly baseUrl: FieldState;
  readonly key: FieldState;
  readonly sendable: string;
  readonly keyDropped: boolean;
}

function useBoundKey(
  provider: Provider,
  baseUrl: FieldState,
  key: FieldState,
  resetModel: (address: string) => void,
): BoundKey {
  const [typedFor, setTypedFor] = useState<string | null>(null);
  const [dropped, setDropped] = useState(false);
  const { change: changeBaseUrl } = baseUrl;
  const { change: changeKey, clear: clearKey } = key;
  const addressNow = listIdOf(provider, baseUrl.value);

  const changedBaseUrl = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const next = listIdOf(provider, event.target.value);
      if (next !== addressNow) resetModel(next);
      if (typedFor !== null && typedFor !== next) {
        clearKey();
        setTypedFor(null);
        setDropped(true);
      }

      changeBaseUrl(event);
    },
    [provider, typedFor, clearKey, changeBaseUrl, addressNow, resetModel],
  );

  const changedKey = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      setTypedFor(event.target.value === "" ? null : addressNow);
      setDropped(false);
      changeKey(event);
    },
    [addressNow, changeKey],
  );

  const cleared = useCallback(() => {
    setTypedFor(null);
    setDropped(false);
    clearKey();
  }, [clearKey]);

  return {
    baseUrl: { ...baseUrl, change: changedBaseUrl },
    key: { ...key, change: changedKey, clear: cleared },
    sendable: typedFor === addressNow ? key.value : "",
    keyDropped: dropped,
  };
}

interface Saved {
  readonly provider: Provider | undefined;
  readonly model: string;
  readonly effort: string;
  readonly choice: CliChoice | undefined;
  readonly address: string;
}

interface Resets {
  readonly setProvider: (provider: Provider) => void;
  readonly resetModel: (id: string) => void;
  readonly setChoice: (choice: CliChoice | undefined) => void;
  readonly clearError: () => void;
  readonly clearKey: () => void;
  readonly stayOnPage: () => void;
}

function useChangeProvider(
  { provider, choice, address }: Readonly<Saved>,
  baseUrl: string,
  { setProvider, resetModel, setChoice, clearError, clearKey, stayOnPage }: Readonly<Resets>,
) {
  return useCallback(
    (event: ChangeEvent<HTMLSelectElement>) => {
      stayOnPage();
      const next = ProviderSchema.parse(event.target.value);
      const saved = next === provider && listIdOf(next, baseUrl) === listIdOf(next, address);
      setProvider(next);
      resetModel(listIdOf(next, baseUrl));
      setChoice(saved ? choice : undefined);
      clearError();
      clearKey();
    },
    [
      provider,
      address,
      baseUrl,
      choice,
      setProvider,
      resetModel,
      setChoice,
      clearError,
      clearKey,
      stayOnPage,
    ],
  );
}

function savedOf(offered: AiView["settings"]): Saved {
  return {
    provider: offered?.provider,
    address: offered?.provider === "openai-compatible" ? offered.baseUrl : "",
    model: offered?.model ?? "",
    effort: offered && "effort" in offered ? offered.effort : "",
    choice: offered && "choice" in offered ? offered.choice : undefined,
  };
}

function useResetModel(
  saved: Saved,
  model: FieldState,
  effort: FieldState,
  setModelTyped: (typed: boolean) => void,
) {
  const { set: setModel } = model;
  const { set: setEffort } = effort;
  const savedId = saved.provider === undefined ? null : listIdOf(saved.provider, saved.address);
  return useCallback(
    (id: string) => {
      setModel(id === savedId ? saved.model : "");
      setEffort(id === savedId ? saved.effort : "");
      setModelTyped(false);
    },
    [setModel, setEffort, setModelTyped, savedId, saved.model, saved.effort],
  );
}

export function useAiFields(view: AiView, stayOnPage: () => void) {
  const { settings, providers, recommendations } = view;
  const offered = settings !== null && providers.includes(settings.provider) ? settings : null;
  const saved = savedOf(offered);

  const [provider, setProvider] = useState<Provider>(
    offered?.provider ?? providers[0] ?? PROVIDERS["openai-compatible"].id,
  );

  const savedBaseUrl = useField(null, saved.address);
  const { model, effort, modelTyped, setModelTyped, changeModel, changeEffort, clearError } =
    useModelFields(provider, saved.model, saved.effort);
  const resetModel = useResetModel(saved, model, effort, setModelTyped);
  const { setChoice, ...cli } = useCliChoice(saved.choice, provider, recommendations, clearError);
  const typedKey = useField();
  const { baseUrl, key, sendable, keyDropped } = useBoundKey(
    provider,
    savedBaseUrl,
    typedKey,
    resetModel,
  );
  const models = useModelList({ provider, baseUrl: baseUrl.value, key: sendable }, view.revision);

  const changeProvider = useChangeProvider(saved, baseUrl.value, {
    setProvider,
    resetModel,
    setChoice,
    clearError,
    clearKey: key.clear,
    stayOnPage,
  });

  return {
    provider,
    providers,
    ...cli,
    baseUrl,
    model,
    effort,
    modelTyped,
    changeModel,
    changeEffort,
    key,
    sendable,
    keyDropped,
    models,
    changeProvider,
  } as const;
}
