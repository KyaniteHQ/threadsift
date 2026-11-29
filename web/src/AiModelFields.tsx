import { type ChangeEvent, type RefObject, useCallback, useMemo, useRef, useState } from "react";

import type { ModelOption, UnsetModel } from "../../src/core/contract/ai-settings-contract.ts";
import { isCliProvider } from "../../src/core/contract/provider-families.ts";
import { AI_TEXT } from "./ai-text.ts";
import { type Choice, ChoiceList } from "./ChoiceList.tsx";
import { filled } from "./filled.ts";
import { type FieldStatus, FormField, joined } from "./FormField.tsx";
import {
  MODEL_FILTER_OVER,
  MODEL_ROWS_SHOWN,
  ModelFilter,
  useModelMatches,
} from "./ModelFilter.tsx";
import { ANOTHER_MODEL, type useAiFields } from "./use-ai-fields.ts";
import { EFFORT_CONTROLS, MODEL_CONTROLS, useFocusAcrossSwap } from "./use-focus-across-swap.ts";
import type { ListView } from "./use-model-list.ts";

type Fields = ReturnType<typeof useAiFields>;

type TextKind = Parameters<typeof FormField>[0]["kind"];

type Listed = Extract<ListView, { readonly kind: "listed" }>;

const STATE_TEXT = {
  "key-needed": AI_TEXT.modelsKeyNeeded,
  "wrong-key": AI_TEXT.modelsWrongKey,
  unreachable: AI_TEXT.modelsUnreachable,
  "no-list": AI_TEXT.modelsNoList,
  empty: AI_TEXT.modelsEmpty,
  refused: AI_TEXT.modelsRefused,
  failed: AI_TEXT.modelsFailed,
} as const satisfies Record<Extract<ListView, { readonly kind: "unlisted" }>["reason"], string>;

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

  if (view.kind !== "unlisted") return { text: "", kind: "note" };

  const text = STATE_TEXT[view.reason];

  if (!RETRYABLE.has(view.reason)) return { text, kind: "stopped" };

  return { text, kind: "stopped", retry: { label: AI_TEXT.modelsTryAgain, run: retry } };
}

function typedModel(value: string, typed: boolean, options: readonly ModelOption[]): boolean {
  return typed || !(value === "" || options.some(({ id }) => id === value));
}

function effortsFor(
  { models, unset }: Readonly<Pick<Listed, "models" | "unset">>,
  model: string,
): readonly string[] | undefined {
  return model === "" ? unset?.efforts : models.find(({ id }) => id === model)?.efforts;
}

function choiceOf({ id, label }: Readonly<ModelOption>): Choice {
  return {
    value: id,
    name: label ?? id,
    detail: label === undefined || label === id ? undefined : id,
  };
}

function unsetChoice(
  unset: Readonly<UnsetModel> | undefined,
  options: readonly ModelOption[],
): Choice {
  const id = unset?.id;

  if (id === undefined) return { value: "", name: AI_TEXT.defaultModel };

  const name = options.find((option) => option.id === id)?.label ?? id;

  return { value: "", name: filled(AI_TEXT.unsetModel, { model: name }) };
}

function withChosen(
  shown: readonly ModelOption[],
  options: readonly ModelOption[],
  chosen: string,
): readonly ModelOption[] {
  if (shown.some(({ id }) => id === chosen)) return shown;

  const kept = options.find(({ id }) => id === chosen);

  return kept === undefined ? shown : [kept, ...shown];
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

function useModelSwap(fields: Fields, listed: boolean, typed: boolean) {
  const list = useRef<HTMLDivElement>(null);
  let mode = "text";

  if (listed) mode = typed ? "other" : "list";

  useFocusAcrossSwap(mode, MODEL_CONTROLS, { list, input: fields.model.ref });

  return list;
}

function useChooseModel(fields: Fields, listed: Listed | null) {
  const { changeModel, effort } = fields;

  return useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const { value } = event.target;
      const levels =
        listed === null || value === ANOTHER_MODEL ? undefined : effortsFor(listed, value);

      changeModel(event);
      if (levels !== undefined && !levels.includes(effort.value)) effort.set("");
    },
    [changeModel, effort, listed],
  );
}

function useModelRows(fields: Fields, { models, unset }: Readonly<Listed>) {
  const [query, changeQuery] = useModelQuery(fields.provider);
  const filtered = models.length > MODEL_FILTER_OVER;
  const matching = useModelMatches(models, filtered ? query : "");
  const shown = matching.slice(0, MODEL_ROWS_SHOWN);
  const { provider } = fields;
  const chosen = fields.model.value;

  const choices = useMemo(() => {
    const rows = withChosen(shown, models, chosen).map((option) => choiceOf(option));
    const first = isCliProvider(provider) ? [unsetChoice(unset, models)] : [];

    return [...first, ...rows, { value: ANOTHER_MODEL, name: AI_TEXT.otherModel }];
  }, [provider, shown, models, unset, chosen]);

  const filter = filtered ? (
    <ModelFilter
      query={query}
      matches={matching.length}
      shown={shown.length}
      change={changeQuery}
    />
  ) : null;

  return { choices, filter };
}

function ListedModels({
  fields,
  listed,
  typed,
  list,
  kind,
  marked,
  disabled,
  help,
}: PickerProps & {
  readonly listed: Listed;
  readonly typed: boolean;
  readonly list: RefObject<HTMLDivElement | null>;
}) {
  const choose = useChooseModel(fields, listed);
  const { choices, filter } = useModelRows(fields, listed);

  return (
    <>
      <ChoiceList
        name="modelChoice"
        label={AI_TEXT.model}
        choices={choices}
        value={typed ? ANOTHER_MODEL : fields.model.value}
        change={choose}
        disabled={disabled}
        help={joined(listed.source === "fixed" ? AI_TEXT.modelsFromDocs : undefined, help)}
        error={typed ? null : fields.model.error}
        marked={marked && kind.required === true}
        required={kind.required === true}
        listRef={list}
      >
        {filter}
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
  const { view, retry } = fields.models;
  const listed = view.kind === "listed" ? view : null;
  const typed = listed !== null && typedModel(fields.model.value, fields.modelTyped, listed.models);
  const list = useModelSwap(fields, listed !== null, typed);
  const tryAgain = useCallback(() => {
    fields.model.ref.current?.focus();
    retry();
  }, [fields.model.ref, retry]);

  if (listed === null)
    return (
      <FormField
        field={fields.model}
        label={AI_TEXT.model}
        kind={kind}
        marked={marked}
        help={help}
        status={statusOf(view, tryAgain)}
      />
    );

  return <ListedModels {...props} listed={listed} typed={typed} list={list} />;
}

function effortChoices(levels: readonly string[]): readonly Choice[] {
  return [
    { value: "", name: AI_TEXT.defaultEffort },
    ...levels.map((level) => ({ value: level, name: level })),
  ];
}

function levelsShown(fields: Fields): readonly string[] | undefined {
  const { view } = fields.models;

  if (view.kind !== "listed") return undefined;

  const { value } = fields.model;

  return typedModel(value, fields.modelTyped, view.models) ? undefined : effortsFor(view, value);
}

export function EffortPicker({ fields, kind, marked, disabled, help }: PickerProps) {
  const levels = levelsShown(fields);
  const list = useRef<HTMLDivElement>(null);

  useFocusAcrossSwap(levels === undefined ? "text" : "list", EFFORT_CONTROLS, {
    list,
    input: fields.effort.ref,
  });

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
      choices={effortChoices(levels)}
      value={fields.effort.value}
      change={fields.changeEffort}
      disabled={disabled}
      help={help}
      listRef={list}
    />
  );
}
