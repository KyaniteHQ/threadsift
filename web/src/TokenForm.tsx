import { useCallback, useState } from "react";

import { TOKEN_NAME_MAX } from "../../src/core/contract/access-wire.ts";
import type { CreatedToken } from "../../src/core/contract/access-wire.ts";
import { DEFAULT_SCOPES, SCOPES } from "../../src/core/contract/agent-token-contract.ts";
import type { Scope } from "../../src/core/contract/agent-token-contract.ts";
import { createToken } from "./access-api.ts";
import { SETTINGS } from "./access-text.ts";
import { BudgetField, DEFAULT_BUDGET_TEXT, useBudgetField } from "./BudgetField.tsx";
import { FormField } from "./FormField.tsx";
import { ScopePicker } from "./ScopePicker.tsx";
import { SwapButton } from "./SwapButton.tsx";
import { useSubmit } from "./use-form.ts";
import type { FieldState } from "./use-form.ts";

const NAME_INPUT = {
  name: "token-name",
  type: "text",
  required: true,
  autoComplete: "off",
  maxLength: TOKEN_NAME_MAX,
} as const;

function useScopes() {
  const [selected, setSelected] = useState<ReadonlyArray<Scope>>(DEFAULT_SCOPES);
  const [error, setError] = useState<string | null>(null);

  const toggle = useCallback((scope: Scope) => {
    setError(null);
    setSelected((current) =>
      SCOPES.filter((each) => (each === scope ? !current.includes(each) : current.includes(each))),
    );
  }, []);

  const reset = useCallback(() => {
    setSelected(DEFAULT_SCOPES);
  }, []);

  return { selected, error, toggle, reset, refuse: setError };
}

function useCreate(
  name: FieldState,
  scopes: Readonly<ReturnType<typeof useScopes>>,
  budget: Readonly<ReturnType<typeof useBudgetField>>,
  {
    created,
    reread,
  }: Readonly<{ created: (token: CreatedToken, value: string) => void; reread: () => void }>,
) {
  const { value, fail, clear } = name;
  const { selected, refuse, reset } = scopes;

  return useCallback(async () => {
    const trimmed = value.trim();

    if (trimmed === "") {
      fail(SETTINGS.tokenNameRequired);

      return;
    }

    fail(null);

    if (selected.length === 0) {
      refuse(SETTINGS.scopesRequired);

      return;
    }

    const limit = budget.read();

    if (limit === undefined) return;

    try {
      const result = await createToken(trimmed, selected, limit.dailyBudget);
      clear();
      reset();
      budget.reset();
      created(result.token, result.value);
    } catch {
      fail(SETTINGS.tokenCreateFailed);
      reread();
    }
  }, [budget, clear, created, fail, reread, refuse, reset, selected, value]);
}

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

  const create = useCreate(name, scopes, budget, { created: finished, reread });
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
    <form inert={blocked} noValidate className="tok-form" onSubmit={onSubmit}>
      <FormField key={round} field={name} label={SETTINGS.tokenName} kind={NAME_INPUT} />
      <ScopePicker selected={scopes.selected} toggle={scopes.toggle} error={scopes.error} />
      <BudgetField field={budget.field} />
      <div className="tok-create">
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
