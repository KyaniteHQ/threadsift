import { useCallback, useMemo, useRef } from "react";
import type { ChangeEvent } from "react";

import type {
  ModelList,
  ModelOption,
  UnsetModel,
} from "../../../src/core/contract/ai-settings-contract.ts";
import { AI_EFFORT_MAX, AI_MODEL_MAX } from "../../../src/core/contract/provider-families.ts";
import type { CliProvider } from "../../../src/core/contract/provider-families.ts";
import { filled } from "../base/filled.ts";
import { FormField, joined } from "../kit/FormField.tsx";
import { AI_TEXT, CLI_TEXT } from "./ai-text.ts";
import { ChoiceList } from "./ChoiceList.tsx";
import type { Choice } from "./ChoiceList.tsx";
import { ANOTHER_MODEL } from "./use-ai-fields.ts";
import type { useAiFields } from "./use-ai-fields.ts";

type Fields = ReturnType<typeof useAiFields>;

interface PickerProps {
  readonly provider: CliProvider;
  readonly listed: ModelList;
  readonly fields: Fields;
  readonly disabled: boolean;
}

const TYPED = { type: "text", autoComplete: "off", required: false } as const;

const MODEL_KIND = { ...TYPED, name: "model", maxLength: AI_MODEL_MAX } as const;

const EFFORT_KIND = { ...TYPED, name: "effort", maxLength: AI_EFFORT_MAX } as const;

function modelHelp({ provider, fields: { recommendation } }: PickerProps): string | undefined {
  const { modelHelp: fallback, catalogHelp } = CLI_TEXT[provider];
  const model =
    recommendation === undefined
      ? fallback
      : filled(AI_TEXT.recommendedModelHelp, { model: recommendation.model });

  return joined(model, catalogHelp);
}

function isTyped({ model, modelTyped }: Fields, options: ReadonlyArray<ModelOption>): boolean {
  return modelTyped || !(model.value === "" || options.some(({ id }) => id === model.value));
}

function effortsFor(
  { models, unset }: ModelList,
  model: string,
): ReadonlyArray<string> | undefined {
  return model === "" ? unset.efforts : models.find(({ id }) => id === model)?.efforts;
}

function choiceOf({ id, label, runs = id }: Readonly<ModelOption>): Choice {
  return {
    value: id,
    name: label ?? id,
    detail: label === undefined || label === runs ? undefined : runs,
  };
}

function unsetChoice({ id }: UnsetModel, options: ReadonlyArray<ModelOption>): Choice {
  if (id === undefined) return { value: "", name: AI_TEXT.defaultModel };

  const name = options.find((option) => option.id === id || option.runs === id)?.label ?? id;

  return { value: "", name: filled(AI_TEXT.unsetModel, { model: name }) };
}

function useChooseModel({ changeModel, effort }: Fields, listed: ModelList) {
  const { value: chosen, set: setEffort } = effort;

  return useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const { value } = event.target;
      const levels = value === ANOTHER_MODEL ? undefined : effortsFor(listed, value);

      changeModel(event);
      if (levels?.includes(chosen) === false) setEffort("");
    },
    [changeModel, setEffort, listed, chosen],
  );
}

export function ModelPicker(props: PickerProps) {
  const { listed, fields, disabled } = props;
  const { models, unset, source } = listed;
  const typed = isTyped(fields, models);
  const list = useRef<HTMLDivElement>(null);
  const choose = useChooseModel(fields, listed);
  const choices = useMemo(
    () => [
      unsetChoice(unset, models),
      ...models.map((option) => choiceOf(option)),
      { value: ANOTHER_MODEL, name: AI_TEXT.otherModel },
    ],
    [models, unset],
  );

  return (
    <>
      <ChoiceList
        name="modelChoice"
        label={AI_TEXT.model}
        choices={choices}
        value={typed ? ANOTHER_MODEL : fields.model.value}
        change={choose}
        disabled={disabled}
        help={joined(source === "fixed" ? AI_TEXT.modelsFromDocs : undefined, modelHelp(props))}
        error={typed ? null : fields.model.error}
        listRef={list}
      />
      {typed ? (
        <FormField field={fields.model} label={AI_TEXT.otherModelLabel} kind={MODEL_KIND} />
      ) : null}
    </>
  );
}

function effortChoices(levels: ReadonlyArray<string>): ReadonlyArray<Choice> {
  return [
    { value: "", name: AI_TEXT.defaultEffort },
    ...levels.map((level) => ({ value: level, name: level })),
  ];
}

export function EffortPicker({ listed, fields, disabled }: PickerProps) {
  const levels = isTyped(fields, listed.models)
    ? listed.typedEfforts
    : effortsFor(listed, fields.model.value);
  const list = useRef<HTMLDivElement>(null);

  if (levels === undefined) {
    return (
      <FormField
        field={fields.effort}
        label={AI_TEXT.effort}
        kind={EFFORT_KIND}
        help={AI_TEXT.effortHelp}
      />
    );
  }

  return (
    <ChoiceList
      name="effort"
      label={AI_TEXT.effort}
      choices={effortChoices(levels)}
      value={fields.effort.value}
      change={fields.effort.change}
      disabled={disabled}
      help={AI_TEXT.effortHelp}
      error={null}
      inline
      listRef={list}
    />
  );
}
