import { allowedAiUrl } from "../../src/core/contract/ai-url.ts";
import {
  keyOptional,
  PROVIDERS,
  isCliProvider,
} from "../../src/core/contract/provider-families.ts";
import type { Provider } from "../../src/core/contract/provider-families.ts";
import { FIELD_KINDS, kindFor } from "./ai-field-kinds.ts";
import { AI_TEXT, CLI_TEXT } from "./ai-text.ts";
import { EffortPicker, ModelPicker } from "./AiModelFields.tsx";
import { AiProviderPicker, CliChoicePicker } from "./AiProviderFields.tsx";
import { FormField, isMixed, joined, RequiredLegend } from "./FormField.tsx";
import type { FieldStatus } from "./FormField.tsx";
import { effortShown } from "./model-levels.ts";
import { ModelRegion } from "./ModelRegion.tsx";
import type { SavedKey, useAiForm } from "./use-ai-form.ts";
import { listIdOf } from "./use-model-list.ts";

type Fields = ReturnType<typeof useAiForm>["fields"];

const SAVED_KEY_TEXT = {
  applies: AI_TEXT.keySet,
  changed: AI_TEXT.keyChanged,
  unreadable: AI_TEXT.keyUnreadable,
  none: AI_TEXT.keyMissing,
} as const;

function keyHelp(provider: Provider, savedKey: SavedKey): string | undefined {
  const status = SAVED_KEY_TEXT[savedKey];

  if (savedKey === "unreadable") return status;

  if (keyOptional(provider)) {
    return joined(savedKey === "changed" ? undefined : status, AI_TEXT.optionalKeyHelp);
  }

  return savedKey === "applies" ? joined(status, AI_TEXT.keyHelp) : status;
}

function keyReserve(provider: Provider, atSavedAddress: SavedKey): ReadonlyArray<string> {
  if (!keyOptional(provider) || (atSavedAddress !== "applies" && atSavedAddress !== "unreadable")) {
    return [];
  }

  return [atSavedAddress, "changed" as const].flatMap((state) => keyHelp(provider, state) ?? []);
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
  if (name === "effort") {
    return isCliProvider(fields.provider) ? AI_TEXT.effortHelp : AI_TEXT.effortHelpApi;
  }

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
  helpReserve,
}: Readonly<{
  name: keyof typeof FIELD_KINDS;
  kind: ReturnType<typeof kindFor>;
  fields: Fields;
  marked: boolean;
  disabled: boolean;
  help: string | undefined;
  helpReserve: ReadonlyArray<string> | undefined;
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
      helpReserve={helpReserve}
      left={fields.models.leave}
      status={name === "key" ? keyStatus(fields) : undefined}
      statusAfterInput
    />
  );
}

interface AiFieldsProps {
  readonly savedTarget: string | null;
  readonly fields: Fields;
  readonly disabled: boolean;
  readonly publicOnly: boolean;
  readonly savedKey: SavedKey;
  readonly keyAtSavedAddress: SavedKey;
}

function controlsOf({ fields, disabled, publicOnly, savedKey, keyAtSavedAddress }: AiFieldsProps) {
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
    ...(keyOptional(fields.provider) ? [FIELD_KINDS.key] : []),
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
        helpReserve={name === "key" ? keyReserve(fields.provider, keyAtSavedAddress) : undefined}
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
