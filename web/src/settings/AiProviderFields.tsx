import { useCallback, useId } from "react";
import type { ChangeEvent, ReactNode } from "react";

import {
  CliChoiceSchema,
  GROK_BOT_PROVIDER,
  isCliProvider,
  PROVIDERS,
} from "../../../src/core/contract/provider-families.ts";
import { AI_TEXT, CLI_TEXT, unavailableSentence } from "../data/ai-text.ts";
import { FieldTop } from "../kit/FieldTop.tsx";
import { joined } from "../kit/FormField.tsx";
import { Icon } from "../kit/Icon.tsx";
import { SETTING_BOX } from "../kit/SettingParts.tsx";
import type { useAiForm } from "./use-ai-form.ts";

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
  const helpId = `${id}-help`;
  const guarded = useCallback(
    (event: ChangeEvent<HTMLSelectElement>) => {
      if (!disabled) change(event);
    },
    [disabled, change],
  );

  return (
    <div className="fld mb-[1lh]">
      <FieldTop control={id} name={label} help={help} helpId={helpId} />
      <span className="grid items-center">
        <select
          id={id}
          name={name}
          className={`st-sel col-start-1 row-start-1 appearance-none pe-s6 ${SETTING_BOX}`}
          value={value}
          aria-describedby={help === undefined ? undefined : helpId}
          aria-disabled={disabled || undefined}
          onChange={guarded}
        >
          {children}
        </select>
        <Icon
          name="chevron"
          className="ic ic-s pointer-events-none col-start-1 row-start-1 me-(--field-pad) justify-self-end"
        />
      </span>
    </div>
  );
}

export function CliChoicePicker({
  fields,
  disabled,
}: Readonly<{ fields: Fields; disabled: boolean }>) {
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

function providerNote({ provider }: Fields): string | undefined {
  if (provider === GROK_BOT_PROVIDER) return AI_TEXT.grokBotKey;

  return isCliProvider(provider) ? CLI_TEXT[provider].keyNotNeeded : undefined;
}

export function AiProviderPicker({
  fields,
  disabled,
}: Readonly<{ fields: Fields; disabled: boolean }>) {
  return (
    <AiSelect
      name="provider"
      label={AI_TEXT.provider}
      value={fields.provider}
      help={joined(providerNote(fields), ...fields.unavailable.map(unavailableSentence))}
      disabled={disabled}
      change={fields.changeProvider}
    >
      {fields.providers.map((provider) => (
        <option key={provider} value={provider}>
          {AI_TEXT[PROVIDERS[provider].label]}
        </option>
      ))}
      {fields.unavailable.length === 0 ? null : (
        <optgroup label={AI_TEXT.unavailableProviders}>
          {fields.unavailable.map(({ provider }) => (
            <option key={provider} value={provider} disabled>
              {AI_TEXT[PROVIDERS[provider].label]}
            </option>
          ))}
        </optgroup>
      )}
    </AiSelect>
  );
}
