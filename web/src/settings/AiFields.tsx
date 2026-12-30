import { GROK_BOT_PROVIDER } from "../../../src/core/contract/provider-families.ts";
import type { CliProvider } from "../../../src/core/contract/provider-families.ts";
import { EffortPicker, ModelPicker } from "./AiModelFields.tsx";
import { AiProviderPicker, CliChoicePicker } from "./AiProviderFields.tsx";
import type { useAiForm } from "./use-ai-form.ts";

type Props = Readonly<{ fields: ReturnType<typeof useAiForm>["fields"]; disabled: boolean }>;

function CustomChoice(props: Props & Readonly<{ provider: CliProvider }>) {
  const { provider, fields } = props;
  const listed = fields.models[provider];

  if (fields.cliChoice !== "custom" || listed === undefined) return null;

  return (
    <div className="grid content-start gap-s2" key={provider}>
      <ModelPicker {...props} listed={listed} />
      <EffortPicker {...props} listed={listed} />
    </div>
  );
}

export function AiFields(props: Props) {
  const { provider } = props.fields;

  return (
    <>
      <AiProviderPicker {...props} />
      {provider === GROK_BOT_PROVIDER ? null : (
        <>
          <CliChoicePicker {...props} />
          <CustomChoice {...props} provider={provider} />
        </>
      )}
    </>
  );
}
