import { useCallback } from "react";

import { DEFAULT_TOKEN_BUDGET } from "../../../src/core/contract/agent-token-contract.ts";
import { SETTINGS } from "../base/access-text.ts";
import { useField } from "../base/use-form.ts";
import type { FieldState } from "../base/use-form.ts";
import { FormField } from "../kit/FormField.tsx";
import { parseBudget } from "./token-budget.ts";

const BUDGET_INPUT = {
  name: "token-budget",
  type: "text",
  autoComplete: "off",
  required: false,
  inputMode: "numeric",
} as const;

export const DEFAULT_BUDGET_TEXT = String(DEFAULT_TOKEN_BUDGET);

export function useBudgetField(initial: string) {
  const field = useField(initial);
  const { value, fail } = field;

  const read = useCallback(() => {
    const budget = parseBudget(value);

    fail(budget === undefined ? SETTINGS.budgetInvalid : null);

    return budget;
  }, [fail, value]);

  return { field, read };
}

export function BudgetField({ field }: Readonly<{ field: FieldState }>) {
  return (
    <FormField
      field={field}
      label={SETTINGS.budgetLabel}
      note={SETTINGS.budgetNote}
      help={SETTINGS.budgetHint}
      kind={BUDGET_INPUT}
    />
  );
}
