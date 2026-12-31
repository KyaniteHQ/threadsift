import { useCallback } from "react";

import {
  DailyBudgetSchema,
  DEFAULT_TOKEN_BUDGET,
} from "../../../src/core/contract/agent-token-contract.ts";
import { SETTINGS } from "../base/access-text.ts";
import { useField } from "../base/use-form.ts";
import type { FieldState } from "../base/use-form.ts";
import { FormField } from "../kit/FormField.tsx";

const BUDGET_INPUT = {
  name: "token-budget",
  type: "text",
  autoComplete: "off",
  required: false,
  inputMode: "numeric",
} as const;

export const DEFAULT_BUDGET_TEXT = String(DEFAULT_TOKEN_BUDGET);

const DIGITS = /^\d+$/u;

function parseBudget(text: string): { readonly dailyBudget: number | null } | undefined {
  const trimmed = text.trim();

  if (trimmed === "") return { dailyBudget: null };

  const limit = DailyBudgetSchema.safeParse(DIGITS.test(trimmed) ? Number(trimmed) : null);

  return limit.success && limit.data !== null ? { dailyBudget: limit.data } : undefined;
}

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
      help={SETTINGS.budgetHint}
      kind={BUDGET_INPUT}
    />
  );
}
