import { useCallback, useId } from "react";
import type { ChangeEvent, ReactNode } from "react";

import { PROVIDERS, CliChoiceSchema } from "../../src/core/contract/provider-families.ts";
import { AI_TEXT, unavailableSentence } from "./ai-text.ts";
import { FieldHelp } from "./FieldHelp.tsx";
import { joined } from "./FormField.tsx";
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
        aria-describedby={help === undefined ? undefined : helpId}
        aria-disabled={disabled || undefined}
        onChange={guarded}
      >
        {children}
      </select>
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

export function AiProviderPicker({
  fields,
  disabled,
}: Readonly<{ fields: Fields; disabled: boolean }>) {
  return (
    <AiSelect
      name="provider"
      label={AI_TEXT.provider}
      value={fields.provider}
      help={joined(...fields.unavailable.map(unavailableSentence))}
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
