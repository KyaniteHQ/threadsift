import type { ComponentProps } from "react";

import { allowedAiUrl } from "../../../src/core/contract/ai-url.ts";
import {
  keyOptional,
  PROVIDERS,
  isCliProvider,
} from "../../../src/core/contract/provider-families.ts";
import { FormField, joined } from "../kit/FormField.tsx";
import type { FieldStatus } from "../kit/FormField.tsx";
import { kindFor } from "./ai-field-kinds.ts";
import type { FIELD_KINDS } from "./ai-field-kinds.ts";
import { AI_TEXT, CLI_TEXT } from "./ai-text.ts";
import { EffortPicker, ModelPicker } from "./AiModelFields.tsx";
import { AiProviderPicker, CliChoicePicker } from "./AiProviderFields.tsx";
import { effortShown } from "./model-levels.ts";
import { ModelRegion } from "./ModelRegion.tsx";
import type { SavedKey, useAiForm } from "./use-ai-form.ts";
import { listIdOf } from "./use-model-list.ts";

type Fields = ReturnType<typeof useAiForm>["fields"];

const CLAUDE_CODE_ROWS = 6;

const KEY_HELP = {
  applies: AI_TEXT.keyHelp,
  changed: AI_TEXT.keyChanged,
  unreadable: undefined,
  none: undefined,
} as const;

function keyHelp(
  { provider }: Fields,
  { savedKey, connect }: Readonly<Pick<Saved, "savedKey" | "connect">>,
): string | undefined {
  return joined(
    keyOptional(provider) ? AI_TEXT.optionalKeyHelp : KEY_HELP[savedKey],
    provider === "openrouter" && !connect ? AI_TEXT.connectUnavailable : undefined,
  );
}

function modelHelp({ provider, recommendation }: Fields): string | undefined {
  if (isCliProvider(provider)) {
    const { modelHelp: fallback, catalogHelp } = CLI_TEXT[provider];
    const model =
      recommendation === undefined
        ? fallback
        : AI_TEXT.recommendedModelHelp.replace("{model}", () => recommendation.model);
    return joined(model, catalogHelp);
  }

  return provider === "workers-ai" ? AI_TEXT.workersAiHelp : undefined;
}

export interface Saved {
  readonly publicOnly: boolean;
  readonly savedKey: SavedKey;
  readonly connect: boolean;
}

function helpFor(name: keyof typeof FIELD_KINDS, fields: Fields, saved: Saved) {
  if (name === "effort") {
    return isCliProvider(fields.provider) ? AI_TEXT.effortHelp : AI_TEXT.effortHelpApi;
  }

  if (name === "key") return keyHelp(fields, saved);

  if (name === "model") return modelHelp(fields);

  return saved.publicOnly ? AI_TEXT.publicUrlHelp : undefined;
}

function keyStatus({ keyDropped }: Fields, savedKey: SavedKey): FieldStatus {
  if (keyDropped) return { text: AI_TEXT.keyDropped, kind: "note" };

  return savedKey === "unreadable"
    ? { text: AI_TEXT.keyUnreadable, kind: "problem" }
    : { text: "", kind: "note" };
}

function AiField({
  name,
  fields,
  saved,
  disabled,
}: Readonly<{
  name: keyof typeof FIELD_KINDS;
  fields: Fields;
  saved: Saved;
  disabled: boolean;
}>) {
  const kind = kindFor(name, fields.provider, saved);
  const help = helpFor(name, fields, saved);

  if (name === "model") {
    return <ModelPicker fields={fields} kind={kind} disabled={disabled} help={help} />;
  }

  if (name === "effort") {
    return <EffortPicker fields={fields} kind={kind} disabled={disabled} help={help} />;
  }

  return (
    <FormField
      field={fields[name]}
      label={AI_TEXT[name]}
      kind={kind}
      help={help}
      left={fields.models.leave}
      status={name === "key" ? keyStatus(fields, saved.savedKey) : undefined}
    />
  );
}

function namesOf(fields: Fields) {
  if (isCliProvider(fields.provider) && fields.cliChoice !== "custom") return [];

  return PROVIDERS[fields.provider].names.filter(
    (name) => name !== "effort" || effortShown(fields),
  );
}

export function AiFields({
  savedTarget,
  fields,
  disabled,
  saved,
}: Pick<ComponentProps<typeof AiField>, "fields" | "disabled" | "saved"> &
  Readonly<{ savedTarget: string | null }>) {
  const names = namesOf(fields);
  const target = listIdOf(fields.provider, fields.baseUrl.value);
  const typesAddress = fields.provider === "openai-compatible";
  const cacheable = !typesAddress || allowedAiUrl(fields.baseUrl.value, saved.publicOnly);
  const part = (name: keyof typeof FIELD_KINDS) => (
    <AiField key={name} name={name} fields={fields} saved={saved} disabled={disabled} />
  );

  return (
    <>
      <AiProviderPicker fields={fields} disabled={disabled} />
      {isCliProvider(fields.provider) ? (
        <CliChoicePicker fields={fields} disabled={disabled} />
      ) : null}
      {names.filter((name) => name !== "model" && name !== "effort").map((name) => part(name))}
      {names.some((name) => name === "model") ? (
        <ModelRegion
          key={target}
          savedTarget={savedTarget}
          target={cacheable ? target : null}
          view={fields.models.view}
          hasTarget={!typesAddress || fields.baseUrl.value.trim() !== ""}
          knownRows={fields.provider === "claude-code" ? CLAUDE_CODE_ROWS : undefined}
          offersEffort={"effort" in PROVIDERS[fields.provider].fields}
          model={part("model")}
          effort={names.some((name) => name === "effort") ? part("effort") : null}
        />
      ) : null}
    </>
  );
}
