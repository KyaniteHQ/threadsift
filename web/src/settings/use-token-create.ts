import { useCallback, useState } from "react";

import type { CreatedToken } from "../../../src/core/contract/access-wire.ts";
import { DEFAULT_SCOPES, SCOPES } from "../../../src/core/contract/agent-token-contract.ts";
import type { Scope } from "../../../src/core/contract/agent-token-contract.ts";
import { SETTINGS } from "../base/access-text.ts";
import type { FieldState } from "../base/use-form.ts";
import { createToken } from "../data/access-api.ts";
import type { useBudgetField } from "./BudgetField.tsx";
import type { Attempt } from "./token-marks.ts";

export function useScopes() {
  const [selected, setSelected] = useState<ReadonlyArray<Scope>>(DEFAULT_SCOPES);
  const [error, setError] = useState<string | null>(null);

  const toggle = useCallback((scope: Scope) => {
    setError(null);
    setSelected((current) =>
      SCOPES.filter((each) => (each === scope ? !current.includes(each) : current.includes(each))),
    );
  }, []);

  return { selected, error, toggle, refuse: setError };
}

export interface Attempting {
  readonly begin: (sent: Readonly<Pick<Attempt, "name" | "scopes">>) => void;
  readonly lost: () => void;
}

export interface Creating extends Attempting {
  readonly created: (token: CreatedToken, value: string) => void;
  readonly reread: () => void;
}

export function useTokenCreate(
  name: FieldState,
  scopes: Readonly<ReturnType<typeof useScopes>>,
  budget: Readonly<ReturnType<typeof useBudgetField>>,
  { created, reread, begin, lost }: Readonly<Creating>,
) {
  const { value, fail, clear } = name;
  const { selected, refuse } = scopes;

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

    begin({ name: trimmed, scopes: selected });

    const result = await createToken(trimmed, selected, limit.dailyBudget);

    if (result.kind === "created") {
      clear();
      created(result.made.token, result.made.value);

      return;
    }

    if (result.kind === "unconfirmed") lost();

    fail(result.kind === "unconfirmed" ? SETTINGS.tokenUnconfirmed : SETTINGS.tokenCreateFailed);
    reread();
  }, [begin, budget, clear, created, fail, lost, reread, refuse, selected, value]);
}
