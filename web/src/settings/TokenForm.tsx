import { useCallback } from "react";

import type { CreatedToken } from "../../../src/core/contract/access-wire.ts";
import { SETTINGS } from "../base/access-text.ts";
import { useFocusOnMount, useSubmit } from "../base/use-form.ts";
import type { FieldState } from "../base/use-form.ts";
import { SETTING_FORM } from "../kit/SettingParts.tsx";
import { SwapButton } from "../kit/SwapButton.tsx";
import { DEFAULT_BUDGET_TEXT, useBudgetField } from "./BudgetField.tsx";
import { TokenFormFields } from "./TokenFormFields.tsx";
import { useScopes, useTokenCreate } from "./use-token-create.ts";
import type { Attempting } from "./use-token-create.ts";

type TokenFormProps = Readonly<{
  blocked: boolean;
  creating: (pending: boolean) => void;
  name: FieldState;
  created: (token: CreatedToken, value: string) => void;
  reread: () => void;
  attempt: Attempting;
  refocus: boolean;
}>;

export function TokenForm({
  name,
  creating,
  blocked,
  created,
  reread,
  attempt,
  refocus,
}: TokenFormProps) {
  const scopes = useScopes();
  const budget = useBudgetField(DEFAULT_BUDGET_TEXT);
  useFocusOnMount(name.ref, refocus);

  const create = useTokenCreate(name, scopes, budget, { created, reread, ...attempt });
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
      <TokenFormFields name={name} scopes={scopes} budget={budget} sending={busy} />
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
