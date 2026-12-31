import { useCallback, useId, useRef, useState } from "react";

import type { Token } from "../../../src/core/contract/access-wire.ts";
import { SETTINGS } from "../base/access-text.ts";
import { filled } from "../base/filled.ts";
import { SAVING_LABEL } from "../base/text.ts";
import { useEscape, useFocusOnMount, useSubmit } from "../base/use-form.ts";
import { changeBudget } from "../data/access-api.ts";
import { Alert } from "../kit/Alert.tsx";
import { BUTTONS_CLASS, PLAIN_BUTTON_CLASS } from "../kit/button-class.ts";
import { FORM_CLASS } from "../kit/form-class.ts";
import { SendingContext } from "../kit/sending-context.ts";
import { SwapButton } from "../kit/SwapButton.tsx";
import { BudgetField, useBudgetField } from "./BudgetField.tsx";

type Edit = Readonly<{
  token: Token;
  changed: (token: Token) => void;
  reread: () => void;
  close: () => void;
}>;

function useBudgetSave({ token: { id, budget }, changed, reread, close }: Edit) {
  const { field, read } = useBudgetField(budget.kind === "unlimited" ? "" : String(budget.limit));
  const [failed, setFailed] = useState(false);

  const run = useCallback(async () => {
    const limit = read();

    if (limit === undefined) return;

    setFailed(false);

    const token = await changeBudget(id, limit.dailyBudget).catch(() => null);

    if (token === null) {
      setFailed(true);
      reread();
    } else {
      changed(token);
      close();
    }
  }, [changed, close, id, read, reread]);

  return { field, failed, ...useSubmit(run) };
}

export function BudgetEdit(edit: Edit) {
  const { token, close } = edit;
  const { field, failed, busy, onSubmit } = useBudgetSave(edit);
  const questionId = useId();
  const form = useRef<HTMLFormElement>(null);
  const cancel = useCallback(() => {
    if (!busy) close();
  }, [busy, close]);
  useFocusOnMount(field.ref);
  useEscape(cancel, form);

  return (
    <form ref={form} noValidate className="basis-full pt-1 pb-2" onSubmit={onSubmit}>
      <fieldset className={FORM_CLASS} aria-labelledby={questionId}>
        <p id={questionId}>{filled(SETTINGS.budgetChangeNamed, { name: token.name })}</p>
        <SendingContext value={busy}>
          <BudgetField field={field} />
        </SendingContext>
        <div className={BUTTONS_CLASS}>
          <SwapButton label={SETTINGS.budgetSave} busyLabel={SAVING_LABEL} busy={busy} />
          <button
            type="button"
            className={PLAIN_BUTTON_CLASS}
            aria-disabled={busy ? true : undefined}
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
