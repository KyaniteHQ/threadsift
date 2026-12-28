import { useCallback, useId } from "react";

import type { Token } from "../../../src/core/contract/access-wire.ts";
import { SETTINGS } from "../base/access-text.ts";
import { filled } from "../base/filled.ts";
import { SAVING_LABEL } from "../base/text.ts";
import { useEscape, useFocusOnMount, useSubmit } from "../base/use-form.ts";
import { Alert } from "../kit/Alert.tsx";
import { SendingContext } from "../kit/sending-context.ts";
import { ASK, SETTING_ACTIONS } from "../kit/SettingParts.tsx";
import { QUIET_BUTTON, SwapButton } from "../kit/SwapButton.tsx";
import { BudgetField, useBudgetField } from "./BudgetField.tsx";

function limitText(budget: Token["budget"]): string {
  return budget.kind === "unlimited" ? "" : String(budget.limit);
}

function useBudgetSave(budget: Token["budget"], save: (dailyBudget: number | null) => void) {
  const { field, read } = useBudgetField(limitText(budget));

  const run = useCallback(() => {
    const limit = read();

    if (limit !== undefined) save(limit.dailyBudget);

    return Promise.resolve();
  }, [read, save]);

  return { field, onSubmit: useSubmit(run).onSubmit };
}

export function BudgetEdit({
  token,
  saving,
  failed,
  save,
  cancel,
}: Readonly<{
  token: Token;
  saving: boolean;
  failed: boolean;
  save: (dailyBudget: number | null) => void;
  cancel: () => void;
}>) {
  const { field, onSubmit } = useBudgetSave(token.budget, save);
  const questionId = useId();
  useFocusOnMount(field.ref);
  useEscape(cancel);

  return (
    <form noValidate className="mt-s2 w-full" onSubmit={onSubmit}>
      <fieldset className={ASK} aria-labelledby={questionId}>
        <p id={questionId} className="m-0 text-body">
          {filled(SETTINGS.budgetChangeNamed, { name: token.name })}
        </p>
        <SendingContext value={saving}>
          <BudgetField field={field} />
        </SendingContext>
        <div className={SETTING_ACTIONS}>
          <SwapButton
            label={SETTINGS.budgetSave}
            busyLabel={SAVING_LABEL}
            busy={saving}
            tone="outlined"
          />
          <button
            type="button"
            className={QUIET_BUTTON}
            aria-disabled={saving ? true : undefined}
            onClick={cancel}
          >
            {SETTINGS.cancel}
          </button>
        </div>
        <Alert text={failed ? SETTINGS.budgetSaveFailed : null} />
      </fieldset>
    </form>
  );
}
