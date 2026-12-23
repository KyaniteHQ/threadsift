import { useCallback, useState } from "react";

import { TOKEN_NAME_MAX } from "../../src/core/contract/access-wire.ts";
import type { CreatedToken } from "../../src/core/contract/access-wire.ts";
import { SETTINGS } from "./access-text.ts";
import { BudgetField, DEFAULT_BUDGET_TEXT, useBudgetField } from "./BudgetField.tsx";
import { FormField } from "./FormField.tsx";
import { ScopePicker } from "./ScopePicker.tsx";
import { SETTING_FORM } from "./SettingParts.tsx";
import { SwapButton } from "./SwapButton.tsx";
import { useSubmit } from "./use-form.ts";
import type { FieldState } from "./use-form.ts";
import { useScopes, useTokenCreate } from "./use-token-create.ts";

const NAME_INPUT = {
  name: "token-name",
  type: "text",
  required: true,
  autoComplete: "off",
  maxLength: TOKEN_NAME_MAX,
} as const;

type TokenFormProps = Readonly<{
  blocked: boolean;
  creating: (pending: boolean) => void;
  name: FieldState;
  created: (token: CreatedToken, value: string) => void;
  reread: () => void;
}>;

export function TokenForm({ name, creating, blocked, created, reread }: TokenFormProps) {
  const scopes = useScopes();
  const budget = useBudgetField(DEFAULT_BUDGET_TEXT);
  const [round, setRound] = useState(0);

  const finished = useCallback(
    (token: CreatedToken, value: string) => {
      setRound((current) => current + 1);
      created(token, value);
    },
    [created],
  );

  const create = useTokenCreate(name, scopes, budget, { created: finished, reread });
  const run = useCallback(async () => {
    creating(true);
    try {
      await create();
    } finally {
      creating(false);
    }
  }, [create, creating]);
  const { busy, onSubmit } = useSubmit(run, blocked);

  return (
    <form inert={blocked} noValidate className={SETTING_FORM} onSubmit={onSubmit}>
      <FormField key={round} field={name} label={SETTINGS.tokenName} kind={NAME_INPUT} />
      <ScopePicker selected={scopes.selected} toggle={scopes.toggle} error={scopes.error} />
      <BudgetField field={budget.field} />
      <div>
        <SwapButton
          label={SETTINGS.createToken}
          busyLabel={SETTINGS.creatingToken}
          busy={busy}
          blocked={blocked}
        />
      </div>
    </form>
  );
}
