import type { ModelOption } from "../../../src/core/contract/ai-settings-contract.ts";
import { isCliProvider } from "../../../src/core/contract/provider-families.ts";
import type { useAiFields } from "./use-ai-fields.ts";
import type { ListView } from "./use-model-list.ts";

type Fields = ReturnType<typeof useAiFields>;

type Listed = Extract<ListView, { readonly kind: "listed" }>;

export function typedModel(
  value: string,
  typed: boolean,
  options: ReadonlyArray<ModelOption>,
): boolean {
  return typed || !(value === "" || options.some(({ id }) => id === value));
}

export function effortsFor(
  { models, unset }: Readonly<Pick<Listed, "models" | "unset">>,
  model: string,
): ReadonlyArray<string> | undefined {
  return model === "" ? unset?.efforts : models.find(({ id }) => id === model)?.efforts;
}

export function levelsShown(fields: Fields): ReadonlyArray<string> | undefined {
  const { view } = fields.models;

  if (view.kind !== "listed") return undefined;

  const { value } = fields.model;

  return typedModel(value, fields.modelTyped, view.models)
    ? view.typedEfforts
    : effortsFor(view, value);
}

export function effortShown(fields: Fields): boolean {
  return isCliProvider(fields.provider) || levelsShown(fields) !== undefined;
}

export function effortToSend(fields: Fields): string {
  const { value } = fields.effort;

  if (isCliProvider(fields.provider) || fields.models.view.kind !== "listed") return value;

  return levelsShown(fields)?.includes(value) === true ? value : "";
}
