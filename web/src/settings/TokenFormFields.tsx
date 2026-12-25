import { TOKEN_NAME_MAX } from "../../../src/core/contract/access-wire.ts";
import { SETTINGS } from "../base/access-text.ts";
import type { FieldState } from "../base/use-form.ts";
import { FormField } from "../kit/FormField.tsx";
import { SendingContext } from "../kit/sending-context.ts";
import { BudgetField } from "./BudgetField.tsx";
import type { useBudgetField } from "./BudgetField.tsx";
import { ScopePicker } from "./ScopePicker.tsx";
import type { useScopes } from "./use-token-create.ts";

const NAME_INPUT = {
  name: "token-name",
  type: "text",
  required: true,
  autoComplete: "off",
  maxLength: TOKEN_NAME_MAX,
} as const;

export function TokenFormFields({
  name,
  scopes,
  budget,
  sending,
}: Readonly<{
  name: FieldState;
  scopes: Readonly<ReturnType<typeof useScopes>>;
  budget: Readonly<ReturnType<typeof useBudgetField>>;
  sending: boolean;
}>) {
  return (
    <SendingContext value={sending}>
      <FormField field={name} label={SETTINGS.tokenName} kind={NAME_INPUT} />
      <ScopePicker selected={scopes.selected} toggle={scopes.toggle} error={scopes.error} />
      <BudgetField field={budget.field} />
    </SendingContext>
  );
}
