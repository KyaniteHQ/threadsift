import { type ChangeEvent, type ReactNode, useCallback, useId } from "react";

import { allowedAiUrl } from "../../src/core/contract/ai-url.ts";
import {
  keyOptional,
  PROVIDERS,
  CliChoiceSchema,
  isCliProvider,
  type Provider,
} from "../../src/core/contract/provider-families.ts";
import { FIELD_KINDS, kindFor } from "./ai-field-kinds.ts";
import { AI_TEXT, CLI_TEXT } from "./ai-text.ts";
import { EffortPicker, ModelPicker } from "./AiModelFields.tsx";
import {
  FieldHelp,
  type FieldStatus,
  FormField,
  isMixed,
  joined,
  RequiredLegend,
} from "./FormField.tsx";
import { effortShown } from "./model-levels.ts";
import { ModelRegion } from "./ModelRegion.tsx";
import type { SavedKey, useAiForm } from "./use-ai-form.ts";
import { listIdOf } from "./use-model-list.ts";

type Fields = ReturnType<typeof useAiForm>["fields"];

function AiSelect({
  name,
  label,
  value,
  children,
  help,
  disabled,
  change,
}: Readonly<{
  name: string;
  label: string;
  value: string;
  children: ReactNode;
  help?: string | undefined;
  disabled: boolean;
  change: (event: ChangeEvent<HTMLSelectElement>) => void;
}>) {
  const id = useId();
  const helpId = help === undefined ? undefined : `${id}-help`;
  const guarded = useCallback(
    (event: ChangeEvent<HTMLSelectElement>) => {
      if (!disabled) change(event);
    },
    [disabled, change],
  );

  return (
    <div className="fld">
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <FieldHelp id={helpId} help={help} />
      <select
        id={id}
        name={name}
        className="st-sel"
        value={value}
        aria-describedby={helpId}
        aria-disabled={disabled || undefined}
        onChange={guarded}
      >
        {children}
      </select>
    </div>
  );
}

function CliChoicePicker({ fields, disabled }: Readonly<{ fields: Fields; disabled: boolean }>) {
  const { cliChoice, fallsBack, recommendation } = fields;
  const options = CliChoiceSchema.options.filter(
    (choice) => choice !== "recommended" || recommendation !== undefined,
  );
  const help = fallsBack ? AI_TEXT.recommendationFallback : AI_TEXT.cliChoices[cliChoice].help;
  return (
    <AiSelect
      name="cliChoice"
      label={AI_TEXT.cliChoice}
      value={cliChoice}
      help={
        recommendation === undefined
          ? help
          : help.replace("{model}", recommendation.model).replace("{effort}", recommendation.effort)
      }
      disabled={disabled}
      change={fields.changeCliChoice}
    >
      {options.map((choice) => (
        <option key={choice} value={choice}>
          {AI_TEXT.cliChoices[choice].label}
        </option>
      ))}
    </AiSelect>
  );
}

export const KEY_HELP_ID = "ai-key-help";

const SAVED_KEY_TEXT = {
  applies: AI_TEXT.keySet,
  changed: AI_TEXT.keyChanged,
  unreadable: AI_TEXT.keyUnreadable,
  none: AI_TEXT.keyMissing,
} as const;

function keyHelp(provider: Provider, savedKey: SavedKey): string | undefined {
  const optional = keyOptional(provider);
  const status = optional && savedKey === "changed" ? undefined : SAVED_KEY_TEXT[savedKey];

  if (savedKey === "unreadable" || (savedKey === "none" && !optional)) return status;

  return joined(status, optional ? AI_TEXT.optionalKeyHelp : AI_TEXT.keyHelp);
}

function modelHelp({ provider, recommendation }: Fields): string | undefined {
  if (isCliProvider(provider)) {
    const { modelHelp: fallback, catalogHelp } = CLI_TEXT[provider];
    const model =
      recommendation === undefined
        ? fallback
        : AI_TEXT.recommendedModelHelp.replace("{model}", recommendation.model);
    return joined(model, catalogHelp);
  }

  return provider === "workers-ai" ? AI_TEXT.workersAiHelp : undefined;
}

function helpFor(
  name: keyof typeof FIELD_KINDS,
  fields: Fields,
  { publicOnly, savedKey }: Readonly<{ publicOnly: boolean; savedKey: SavedKey }>,
) {
  if (name === "effort")
    return isCliProvider(fields.provider) ? AI_TEXT.effortHelp : AI_TEXT.effortHelpApi;

  if (name === "key") return keyHelp(fields.provider, savedKey);

  if (name === "model") return modelHelp(fields);

  return publicOnly ? AI_TEXT.publicUrlHelp : undefined;
}

function keyStatus({ keyDropped }: Fields): FieldStatus {
  return { text: keyDropped ? AI_TEXT.keyDropped : "", kind: "note" };
}

function AiField({
  name,
  kind,
  fields,
  marked,
  disabled,
  help,
}: Readonly<{
  name: keyof typeof FIELD_KINDS;
  kind: ReturnType<typeof kindFor>;
  fields: Fields;
  marked: boolean;
  disabled: boolean;
  help: string | undefined;
}>) {
  const picker = { fields, kind, marked, disabled, help };

  if (name === "model") return <ModelPicker {...picker} />;

  if (name === "effort") return <EffortPicker {...picker} />;

  return (
    <FormField
      field={fields[name]}
      label={AI_TEXT[name]}
      kind={kind}
      marked={marked}
      help={help}
      helpId={name === "key" ? KEY_HELP_ID : undefined}
      left={fields.models.leave}
      status={name === "key" ? keyStatus(fields) : undefined}
    />
  );
}

function AiProviderPicker({ fields, disabled }: Readonly<{ fields: Fields; disabled: boolean }>) {
  return (
    <AiSelect
      name="provider"
      label={AI_TEXT.provider}
      value={fields.provider}
      disabled={disabled}
      change={fields.changeProvider}
    >
      {fields.providers.map((provider) => (
        <option key={provider} value={provider}>
          {AI_TEXT[PROVIDERS[provider].label]}
        </option>
      ))}
    </AiSelect>
  );
}

interface AiFieldsProps {
  readonly savedTarget: string | null;
  readonly fields: Fields;
  readonly disabled: boolean;
  readonly publicOnly: boolean;
  readonly savedKey: SavedKey;
}

function controlsOf({ fields, disabled, publicOnly, savedKey }: AiFieldsProps) {
  const cli = isCliProvider(fields.provider);
  const names =
    cli && fields.cliChoice !== "custom"
      ? []
      : PROVIDERS[fields.provider].names.filter((name) => name !== "effort" || effortShown(fields));
  const kinds = names.map((name) => ({
    name,
    kind: kindFor(
      name,
      fields.provider,
      publicOnly,
      savedKey !== "applies" && (!keyOptional(fields.provider) || savedKey === "unreadable"),
    ),
  }));

  const offersEffort = "effort" in PROVIDERS[fields.provider].fields;
  const marked = isMixed([
    ...kinds.map(({ kind }) => kind),
    ...(offersEffort ? [FIELD_KINDS.effort] : []),
  ]);
  const controls = kinds.map(({ name, kind }) => ({
    name,
    field: (
      <AiField
        key={name}
        name={name}
        kind={kind}
        fields={fields}
        marked={marked}
        disabled={disabled}
        help={helpFor(name, fields, { publicOnly, savedKey })}
      />
    ),
  }));
  return { controls, marked, offersEffort, cli };
}

export function AiFields(props: AiFieldsProps) {
  const { fields, disabled, publicOnly, savedKey } = props;
  const { controls, marked, offersEffort, cli } = controlsOf(props);
  const target = listIdOf(fields.provider, fields.baseUrl.value);
  const cacheable =
    fields.provider !== "openai-compatible" || allowedAiUrl(fields.baseUrl.value, publicOnly);
  const model = controls.find(({ name }) => name === "model")?.field;
  return (
    <>
      <AiProviderPicker fields={fields} disabled={disabled} />
      {cli ? <CliChoicePicker fields={fields} disabled={disabled} /> : null}
      {marked ? <RequiredLegend /> : null}
      {controls
        .filter(({ name }) => name !== "model" && name !== "effort")
        .map((control) => control.field)}
      {model === undefined ? null : (
        <ModelRegion
          key={target}
          savedTarget={props.savedTarget}
          target={cacheable ? target : null}
          view={fields.models.view}
          hasTarget={fields.provider !== "openai-compatible" || fields.baseUrl.value.trim() !== ""}
          offersEffort={offersEffort}
          modelHelp={modelHelp(fields)}
          effortHelp={helpFor("effort", fields, { publicOnly, savedKey })}
          model={model}
          effort={controls.find(({ name }) => name === "effort")?.field}
        />
      )}
    </>
  );
}
