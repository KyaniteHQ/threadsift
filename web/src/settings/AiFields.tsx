import {
  AI_EFFORT_MAX,
  AI_MODEL_MAX,
  GROK_BOT_PROVIDER,
} from "../../../src/core/contract/ai-provider-contract.ts";
import type { CliProvider } from "../../../src/core/contract/ai-provider-contract.ts";
import type { ModelOption } from "../../../src/core/contract/ai-settings-contract.ts";
import { filled } from "../base/filled.ts";
import { FormField, joined } from "../kit/FormField.tsx";
import { SelectField } from "../kit/SelectField.tsx";
import { AI_TEXT, CLI_TEXT, PROVIDER_NAMES, unavailableSentence } from "./ai-text.ts";
import { CLI_DEFAULT, OTHER_MODEL, RECOMMENDED } from "./use-ai-fields.ts";
import type { useAiFields } from "./use-ai-fields.ts";

type Fields = Readonly<ReturnType<typeof useAiFields>>;

type Props = Readonly<{ fields: Fields; busy: boolean }>;

const TYPED = { type: "text", autoComplete: "off", required: false } as const;

const MODEL_KIND = { ...TYPED, name: "model", maxLength: AI_MODEL_MAX } as const;

const EFFORT_KIND = { ...TYPED, name: "effort", maxLength: AI_EFFORT_MAX } as const;

function ProviderPicker({ fields, busy }: Props) {
  const { provider, providers, unavailable } = fields;
  const signIn = provider === GROK_BOT_PROVIDER ? AI_TEXT.grokBotKey : CLI_TEXT[provider].signIn;

  return (
    <SelectField
      name="provider"
      label={AI_TEXT.provider}
      value={provider}
      help={joined(AI_TEXT.help, signIn, ...unavailable.map((each) => unavailableSentence(each)))}
      busy={busy}
      change={fields.changeProvider}
    >
      {providers.map((each) => (
        <option key={each} value={each}>
          {PROVIDER_NAMES[each]}
        </option>
      ))}
      {unavailable.length === 0 ? null : (
        <optgroup label={AI_TEXT.unavailableProviders}>
          {unavailable.map((each) => (
            <option key={each.provider} value={each.provider} disabled>
              {PROVIDER_NAMES[each.provider]}
            </option>
          ))}
        </optgroup>
      )}
    </SelectField>
  );
}

function modelName({ id, label, runs = id }: Readonly<ModelOption>): string {
  return label === undefined || label === runs ? (label ?? id) : `${label} (${runs})`;
}

function modelHint(
  { picked, fallsBack, recommendation, effort }: Fields,
  provider: CliProvider,
): string | undefined {
  if (fallsBack) return AI_TEXT.recommendationFallback;

  if (picked === RECOMMENDED) return filled(AI_TEXT.recommendedHelp, { ...recommendation });

  if (picked !== CLI_DEFAULT) return undefined;

  if (effort.value === "") return AI_TEXT.cliDefaultHelp;

  return recommendation === undefined
    ? CLI_TEXT[provider].modelHelp
    : filled(AI_TEXT.recommendedModelHelp, { ...recommendation });
}

function ModelPicker({ provider, fields, busy }: Props & Readonly<{ provider: CliProvider }>) {
  const { listed, recommendation, picked, fallsBack, typed } = fields;
  const value = fallsBack ? CLI_DEFAULT : picked;

  return (
    <SelectField
      name="modelChoice"
      label={AI_TEXT.model}
      value={typed ? OTHER_MODEL : value}
      help={joined(
        listed?.source === "fixed" ? AI_TEXT.modelsFromDocs : null,
        CLI_TEXT[provider].catalogHelp,
      )}
      hint={modelHint(fields, provider)}
      busy={busy}
      change={fields.pick}
    >
      {recommendation === undefined ? null : (
        <option value={RECOMMENDED}>{filled(AI_TEXT.recommended, { ...recommendation })}</option>
      )}
      <option value={CLI_DEFAULT}>{AI_TEXT.cliDefault}</option>
      {listed?.models.map((option) => (
        <option key={option.id} value={option.id}>
          {modelName(option)}
        </option>
      ))}
      {listed === undefined ? null : <option value={OTHER_MODEL}>{AI_TEXT.otherModel}</option>}
    </SelectField>
  );
}

function EffortPicker({ fields: { effort, efforts }, busy }: Props) {
  if (efforts === null) {
    return (
      <FormField
        field={effort}
        label={AI_TEXT.effort}
        kind={EFFORT_KIND}
        help={AI_TEXT.effortHelp}
      />
    );
  }

  return efforts.length === 0 ? null : (
    <SelectField
      name="effort"
      label={AI_TEXT.effort}
      value={effort.value}
      help={AI_TEXT.effortHelp}
      busy={busy}
      change={effort.set}
    >
      <option value="">{AI_TEXT.defaultEffort}</option>
      {efforts.map((level) => (
        <option key={level} value={level}>
          {level}
        </option>
      ))}
    </SelectField>
  );
}

export function AiFields({ fields, busy }: Props) {
  const { provider, typed, model } = fields;

  return (
    <>
      <ProviderPicker fields={fields} busy={busy} />
      {provider === GROK_BOT_PROVIDER ? null : (
        <>
          <ModelPicker provider={provider} fields={fields} busy={busy} />
          {typed ? (
            <FormField field={model} label={AI_TEXT.otherModelLabel} kind={MODEL_KIND} />
          ) : null}
          <EffortPicker fields={fields} busy={busy} />
        </>
      )}
    </>
  );
}
