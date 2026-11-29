import { type ChangeEvent, type RefObject, useCallback, useRef, useState } from "react";

import type {
  ModelOption,
  ModelUnlistedReason,
} from "../../src/core/contract/ai-settings-contract.ts";
import { isCliProvider } from "../../src/core/contract/provider-families.ts";
import { AI_TEXT } from "./ai-text.ts";
import { type Choice, ChoiceList } from "./ChoiceList.tsx";
import { type FieldStatus, FormField } from "./FormField.tsx";
import { MODEL_FILTER_OVER, ModelFilter, modelsMatching } from "./ModelFilter.tsx";
import { ANOTHER_MODEL, type useAiFields } from "./use-ai-fields.ts";
import { EFFORT_CONTROLS, MODEL_CONTROLS, useFocusAcrossSwap } from "./use-focus-across-swap.ts";
import { type ListView, listViewOf } from "./use-model-list.ts";

type Fields = ReturnType<typeof useAiFields>;

type TextKind = Parameters<typeof FormField>[0]["kind"];

const STATE_TEXT = {
  "key-needed": AI_TEXT.modelsKeyNeeded,
  "wrong-key": AI_TEXT.modelsWrongKey,
  unreachable: AI_TEXT.modelsUnreachable,
  "no-list": AI_TEXT.modelsNoList,
  empty: AI_TEXT.modelsEmpty,
  refused: AI_TEXT.modelsRefused,
  failed: AI_TEXT.modelsFailed,
} as const satisfies Record<ModelUnlistedReason | "failed", string>;

const RETRYABLE: ReadonlySet<string> = new Set(["unreachable", "failed"]);

interface PickerProps {
  readonly fields: Fields;
  readonly kind: TextKind;
  readonly marked: boolean;
  readonly disabled: boolean;
  readonly help: string | undefined;
}

function statusOf(view: ListView, retry: () => void): FieldStatus {
  if (view.kind === "loading") return { text: AI_TEXT.modelsLoading, kind: "loading" };

  if (view.kind !== "unlisted") return { text: "", kind: "stopped" };

  const text = STATE_TEXT[view.reason];

  if (!RETRYABLE.has(view.reason)) return { text, kind: "stopped" };

  return { text, kind: "stopped", retry: { label: AI_TEXT.modelsTryAgain, run: retry } };
}

function typedModel(value: string, typed: boolean, options: readonly ModelOption[]): boolean {
  return typed || !(value === "" || options.some(({ id }) => id === value));
}

function modelOf(
  fields: Fields,
  options: readonly ModelOption[],
  value = fields.model.value,
): ModelOption | undefined {
  if (typedModel(value, value === ANOTHER_MODEL || fields.modelTyped, options)) return undefined;

  if (value !== "") return options.find(({ id }) => id === value);

  const recommended = fields.recommendation?.model;

  return options.find(({ id }) => id === recommended) ?? options[0];
}

function choiceOf({ id, label }: Readonly<ModelOption>): Choice {
  return {
    value: id,
    name: label ?? id,
    detail: label === undefined || label === id ? undefined : id,
  };
}

function withChosen(
  matching: readonly ModelOption[],
  options: readonly ModelOption[],
  chosen: string,
): readonly ModelOption[] {
  if (matching.some(({ id }) => id === chosen)) return matching;

  const kept = options.find(({ id }) => id === chosen);

  return kept === undefined ? matching : [kept, ...matching];
}

function useModelQuery(provider: Fields["provider"]) {
  const [filter, setFilter] = useState({ provider, query: "" });

  const change = useCallback(
    (query: string) => {
      setFilter({ provider, query });
    },
    [provider],
  );

  return [filter.provider === provider ? filter.query : "", change] as const;
}

function modelChoices(
  fields: Fields,
  options: readonly ModelOption[],
  matching: readonly ModelOption[],
): readonly Choice[] {
  const shown = withChosen(matching, options, fields.model.value).map((option) => choiceOf(option));
  const first = isCliProvider(fields.provider) ? [{ value: "", name: AI_TEXT.defaultModel }] : [];

  return [...first, ...shown, { value: ANOTHER_MODEL, name: AI_TEXT.otherModel }];
}

function useModelSwap(fields: Fields, listed: boolean, typed: boolean) {
  const list = useRef<HTMLDivElement>(null);
  const { ref: input } = fields.model;
  const controls = useCallback(
    () => [
      list.current?.querySelector<HTMLInputElement>("input:checked, input") ?? null,
      input.current,
    ],
    [input],
  );
  let mode = "text";

  if (listed) mode = typed ? "other" : "list";

  useFocusAcrossSwap(mode, MODEL_CONTROLS, controls);

  return list;
}

function useChooseModel(fields: Fields, options: readonly ModelOption[] | null) {
  const { changeModel, effort } = fields;

  return useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const levels =
        options === null ? undefined : modelOf(fields, options, event.target.value)?.efforts;

      changeModel(event);
      if (levels !== undefined && !levels.includes(effort.value)) effort.set("");
    },
    [changeModel, effort, fields, options],
  );
}

function ListedModels({
  fields,
  options,
  typed,
  list,
  kind,
  marked,
  disabled,
  help,
}: PickerProps & {
  readonly options: readonly ModelOption[];
  readonly typed: boolean;
  readonly list: RefObject<HTMLDivElement | null>;
}) {
  const [query, changeQuery] = useModelQuery(fields.provider);
  const choose = useChooseModel(fields, options);
  const filtered = options.length > MODEL_FILTER_OVER;
  const matching = filtered ? modelsMatching(options, query) : options;

  return (
    <>
      <ChoiceList
        name="modelChoice"
        label={AI_TEXT.model}
        choices={modelChoices(fields, options, matching)}
        value={typed ? ANOTHER_MODEL : fields.model.value}
        change={choose}
        disabled={disabled}
        help={help}
        error={typed ? null : fields.model.error}
        marked={marked && kind.required === true}
        listRef={list}
      >
        {filtered ? (
          <ModelFilter query={query} matches={matching.length} change={changeQuery} />
        ) : null}
      </ChoiceList>
      {typed ? (
        <FormField
          field={fields.model}
          label={AI_TEXT.otherModelLabel}
          kind={kind}
          marked={marked}
        />
      ) : null}
    </>
  );
}

export function ModelPicker(props: PickerProps) {
  const { fields, kind, marked, help } = props;
  const view = listViewOf(fields.models);
  const options = view.kind === "listed" ? view.models : null;
  const typed = options !== null && typedModel(fields.model.value, fields.modelTyped, options);
  const list = useModelSwap(fields, options !== null, typed);

  if (options === null)
    return (
      <FormField
        field={fields.model}
        label={AI_TEXT.model}
        kind={kind}
        marked={marked}
        help={help}
        status={statusOf(view, fields.models.retry)}
      />
    );

  return <ListedModels {...props} options={options} typed={typed} list={list} />;
}

function effortChoices(levels: readonly string[], value: string): readonly Choice[] {
  const shown = value === "" || levels.includes(value) ? levels : [...levels, value];

  return [
    { value: "", name: AI_TEXT.defaultEffort },
    ...shown.map((level) => ({ value: level, name: level })),
  ];
}

export function EffortPicker({ fields, kind, marked, disabled, help }: PickerProps) {
  const view = listViewOf(fields.models);
  const options = view.kind === "listed" ? view.models : null;
  const levels = options === null ? undefined : modelOf(fields, options)?.efforts;
  const list = useRef<HTMLDivElement>(null);
  const { ref: input } = fields.effort;
  const controls = useCallback(
    () => [
      list.current?.querySelector<HTMLInputElement>("input:checked, input") ?? null,
      input.current,
    ],
    [input],
  );

  useFocusAcrossSwap(levels === undefined ? "text" : "list", EFFORT_CONTROLS, controls);

  if (levels === undefined)
    return (
      <FormField
        field={fields.effort}
        label={AI_TEXT.effort}
        kind={kind}
        marked={marked}
        help={help}
      />
    );

  return (
    <ChoiceList
      name="effort"
      label={AI_TEXT.effort}
      choices={effortChoices(levels, fields.effort.value)}
      value={fields.effort.value}
      change={fields.changeEffort}
      disabled={disabled}
      help={help}
      listRef={list}
    />
  );
}
