import { GROK_BOT_PROVIDER } from "../../../src/core/contract/provider-families.ts";
import { EffortPicker, ModelPicker } from "./AiModelFields.tsx";
import { AiProviderPicker, CliChoicePicker } from "./AiProviderFields.tsx";
import type { useAiForm } from "./use-ai-form.ts";

type Props = Readonly<{ fields: ReturnType<typeof useAiForm>["fields"]; disabled: boolean }>;

function CustomChoice({ fields, disabled }: Props) {
  const { provider, models, cliChoice } = fields;
  const listed = provider === GROK_BOT_PROVIDER ? undefined : models[provider];

  if (cliChoice !== "custom" || provider === GROK_BOT_PROVIDER || listed === undefined) return null;

  const picker = { provider, listed, fields, disabled };

  return (
    <div className="grid content-start gap-s2" key={provider}>
      <ModelPicker {...picker} />
      <EffortPicker {...picker} />
    </div>
  );
}

export function AiFields(props: Props) {
  return (
    <>
      <AiProviderPicker {...props} />
      {props.fields.provider === GROK_BOT_PROVIDER ? null : (
        <>
          <CliChoicePicker {...props} />
          <CustomChoice {...props} />
        </>
      )}
    </>
  );
}
