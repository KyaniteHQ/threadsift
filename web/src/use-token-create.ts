import { useCallback, useState } from "react";

import type { CreatedToken } from "../../src/core/contract/access-wire.ts";
import { DEFAULT_SCOPES, SCOPES } from "../../src/core/contract/agent-token-contract.ts";
import type { Scope } from "../../src/core/contract/agent-token-contract.ts";
import { createToken } from "./access-api.ts";
import { SETTINGS } from "./access-text.ts";
import type { useBudgetField } from "./BudgetField.tsx";
import type { FieldState } from "./use-form.ts";

export function useScopes() {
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

export function useTokenCreate(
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
